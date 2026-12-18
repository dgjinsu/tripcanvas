import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// 빌드할 때만 서비스 워커(dist/sw.js)를 만든다(결정 0077).
// sw/sw.js의 두 자리에 이번 빌드의 껍데기 파일 목록과 지문을 넣는다.
// 개발 서버에는 /sw.js가 없다. 화면도 개발 중에는 등록하지 않는다(src/offline/serviceWorker.ts).

const TEMPLATE = fileURLToPath(new URL("./sw/sw.js", import.meta.url));

/** 미리 받아 두지 않는 파일. 소스맵은 화면이 쓰지 않는다 */
function skipped(file: string): boolean {
  return file.endsWith(".map") || file === "sw.js";
}

function publicFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? publicFiles(full, base)
      : [path.relative(base, full).split(path.sep).join("/")];
  });
}

export function serviceWorker(): Plugin {
  let publicDir = "";
  return {
    name: "tripcanvas:service-worker",
    apply: "build",
    // index.html은 Vite의 HTML 플러그인이 generateBundle에서 내놓는다. 그 뒤에 돈다.
    enforce: "post",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle(_options, bundle) {
      const hash = createHash("sha256");
      const files = new Map<string, string | Uint8Array>();
      for (const [file, output] of Object.entries(bundle)) {
        files.set(file, output.type === "chunk" ? output.code : output.source);
      }
      if (publicDir) {
        for (const file of publicFiles(publicDir)) {
          files.set(file, readFileSync(path.join(publicDir, file)));
        }
      }
      const shell = [...files.keys()].filter((file) => !skipped(file)).sort();
      for (const file of shell) {
        hash
          .update(file)
          .update("\0")
          .update(files.get(file) ?? "");
      }
      if (!shell.includes("index.html")) {
        this.error("서비스 워커에 넣을 index.html이 빌드 결과에 없다");
      }
      // 서비스 워커 코드만 바뀌어도 새 껍데기로 받게 원본도 지문에 넣는다.
      const template = readFileSync(TEMPLATE, "utf8");
      hash.update(template);
      const urls = shell.map((file) => `/${file}`);
      const source = template
        .replace(
          '"__SHELL_VERSION__"',
          JSON.stringify(hash.digest("hex").slice(0, 16)),
        )
        .replace('"__SHELL_FILES__"', JSON.stringify(urls));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
