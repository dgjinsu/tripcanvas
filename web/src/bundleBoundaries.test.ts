import ts from "typescript";
import { describe, expect, it } from "vitest";

// 큰 라이브러리가 첫 화면 묶음에 다시 들어오지 않게 지킨다(결정 0110).
// 어느 화면에서 정적으로 가져오는(`import ... from`) 모듈만 따라간다. `import()`로 나중에 받는 것과 `import type`은 따라가지 않는다.
// 실패하면 그 라이브러리까지 가는 import 길을 보여 준다. 길 가운데 하나를 `import()`나 가벼운 파일로 끊는다.

const sources = import.meta.glob<string>(
  ["./**/*.ts", "./**/*.tsx", "!./**/*.test.ts", "!./**/*.test.tsx"],
  { query: "?raw", import: "default", eager: true },
);

/** 실시간 연결과 Yjs. 여행 문서를 여는 화면만 받는다 */
const REALTIME = [
  "yjs",
  "y-indexeddb",
  "y-protocols",
  "@hocuspocus/provider",
] as const;
/** 해외 지도. 해외 여행을 열 때만 받는다(`map/loadWorldMap.ts`) */
const WORLD_MAP = ["maplibre-gl"] as const;
/** 핀 페이지 편집기. 페이지를 열 때만 받는다(`tripMap/PinPageLoader.tsx`) */
const EDITOR = [
  "@blocknote/core",
  "@blocknote/react",
  "@blocknote/mantine",
  "@mantine/core",
  "@mantine/hooks",
  "y-prosemirror",
] as const;

function resolveLocal(from: string, spec: string): string | null {
  const base = new URL(spec, `file:///${from.slice(2)}`).pathname.slice(1);
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ]) {
    if (`./${candidate}` in sources) {
      return `./${candidate}`;
    }
  }
  return null;
}

function packageName(spec: string): string {
  const parts = spec.split("?")[0]!.split("/");
  return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
}

/** 파일이 정적으로 가져오는 모듈. 우리 파일은 `./` 경로, 패키지는 이름이다 */
function staticImports(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    sources[file]!,
    ts.ScriptTarget.Latest,
    false,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  for (const statement of source.statements) {
    let spec: ts.Expression | undefined;
    if (ts.isImportDeclaration(statement)) {
      if (statement.importClause?.isTypeOnly) {
        continue;
      }
      spec = statement.moduleSpecifier;
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) {
        continue;
      }
      spec = statement.moduleSpecifier;
    }
    if (spec === undefined || !ts.isStringLiteral(spec)) {
      continue;
    }
    const text = spec.text;
    if (text.startsWith(".")) {
      const local = resolveLocal(file, text);
      if (local !== null) {
        found.push(local);
      }
    } else {
      found.push(packageName(text));
    }
  }
  return found;
}

/** 시작 파일에서 닿는 패키지 가운데 막은 것과, 거기까지 가는 길 */
function reachedPackages(
  start: string,
  blocked: readonly string[],
): Record<string, string[]> {
  const parent = new Map<string, string | null>([[start, null]]);
  const queue = [start];
  const reached: Record<string, string[]> = {};
  while (queue.length > 0) {
    const file = queue.shift()!;
    for (const next of staticImports(file)) {
      if (parent.has(next)) {
        continue;
      }
      parent.set(next, file);
      if (next.startsWith("./")) {
        queue.push(next);
      } else if (blocked.includes(next)) {
        const path: string[] = [];
        for (let at: string | null = next; at !== null;) {
          path.unshift(at);
          at = parent.get(at) ?? null;
        }
        reached[next] = path;
      }
    }
  }
  return reached;
}

describe("묶음 경계", () => {
  it("시작 파일이 있다", () => {
    for (const file of [
      "./main.tsx",
      "./pages/TripPage.tsx",
      "./demo/DemoPage.tsx",
    ]) {
      expect(sources[file]).toBeTypeOf("string");
    }
  });

  it("첫 화면 묶음에는 실시간 연결, 해외 지도, 핀 페이지 편집기가 없다", () => {
    expect(
      reachedPackages("./main.tsx", [...REALTIME, ...WORLD_MAP, ...EDITOR]),
    ).toEqual({});
  });

  it("여행 화면 묶음에는 해외 지도와 핀 페이지 편집기가 없다", () => {
    for (const page of ["./pages/TripPage.tsx", "./demo/DemoPage.tsx"]) {
      expect(reachedPackages(page, [...WORLD_MAP, ...EDITOR])).toEqual({});
    }
  });

  it("막은 패키지까지 가는 길을 찾는다", () => {
    // 경계를 찾는 코드가 맞는지 본다. 여행 화면은 Yjs를 가져온다.
    expect(reachedPackages("./pages/TripPage.tsx", ["yjs"]).yjs?.at(-1)).toBe(
      "yjs",
    );
  });
});
