import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, type Plugin } from "vite";

// 빌드할 때만 서비스 워커(dist/sw.js)를 만든다(결정 0077).
// sw/sw.js의 네 자리에 이번 빌드의 껍데기 파일 목록과 지문, 공유받은 사진의 조각 고르기(결정 0083),
// 푸시 알림 고르기(결정 0092)를 넣는다.
// 개발 서버에는 /sw.js가 없다. 화면도 개발 중에는 등록하지 않는다(src/offline/serviceWorker.ts).

const TEMPLATE = fileURLToPath(new URL("./sw/sw.js", import.meta.url));
/** 서비스 워커에 묶어 넣는 모듈. 화면과 같은 사진 읽기를 쓴다 */
const SHARE_KEEP = fileURLToPath(
  new URL("./src/share/shareKeep.ts", import.meta.url),
);
const SHARE_KEEP_NAME = "tripcanvasShareKeep";
/** 받은 푸시로 띄울 알림을 정하는 모듈. 화면도 같은 주소 짓기를 쓴다 */
const PUSH_NOTICE = fileURLToPath(
  new URL("./src/push/pushNotice.ts", import.meta.url),
);
const PUSH_NOTICE_NAME = "tripcanvasPushNotice";

/** 미리 받아 두지 않는 파일. 소스맵은 화면이 쓰지 않는다 */
function skipped(file: string): boolean {
  return file.endsWith(".map") || file === "sw.js";
}

/**
 * 미리 받아 두지 않는 패키지. 영업시간 읽기(결정 0105)는 크고, 해외 장소의 값을 서버에서 받은 뒤에만 쓴다.
 * 이 패키지만 든 묶음을 뺀다. 화면 코드가 섞인 묶음은 빼지 않는다.
 */
const NETWORK_ONLY = ["/node_modules/opening_hours/", "/node_modules/suncalc/"];

function networkOnlyFiles(
  bundle: Record<string, { type: string; modules?: object }>,
): Set<string> {
  const files = new Set<string>();
  for (const [file, output] of Object.entries(bundle)) {
    if (output.type !== "chunk" || !output.modules) {
      continue;
    }
    const ids = Object.keys(output.modules).map((id) =>
      id.replaceAll("\\", "/"),
    );
    if (
      ids.some((id) => id.includes(NETWORK_ONLY[0] ?? "")) &&
      ids.every(
        (id) =>
          id.startsWith("\0") || NETWORK_ONLY.some((dir) => id.includes(dir)),
      )
    ) {
      files.add(file);
    }
  }
  return files;
}

function publicFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory()
      ? publicFiles(full, base)
      : [path.relative(base, full).split(path.sep).join("/")];
  });
}

/**
 * 모듈 하나를 한 덩어리 스크립트로 묶는다. 서비스 워커는 모듈을 가져오지 않는 옛 방식이라 import를 남기지 않는다.
 * 돌려주는 글은 내보낸 함수들을 값으로 내는 식이다
 */
async function bundleModule(entry: string, name: string): Promise<string> {
  const result = await build({
    configFile: false,
    envFile: false,
    logLevel: "silent",
    publicDir: false,
    root: fileURLToPath(new URL(".", import.meta.url)),
    build: {
      write: false,
      emptyOutDir: false,
      minify: true,
      sourcemap: false,
      lib: {
        entry,
        formats: ["iife"],
        name,
        fileName: () => `${name}.js`,
      },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  for (const output of outputs) {
    if (!("output" in output)) {
      continue;
    }
    for (const item of output.output) {
      if (item.type === "chunk" && item.isEntry) {
        return `(() => {\n${item.code}\nreturn ${name};\n})()`;
      }
    }
  }
  throw new Error(`서비스 워커에 넣을 ${entry}를 묶지 못했다`);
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
    async generateBundle(_options, bundle) {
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
      const later = networkOnlyFiles(bundle);
      const shell = [...files.keys()]
        .filter((file) => !skipped(file) && !later.has(file))
        .sort();
      for (const file of shell) {
        hash
          .update(file)
          .update("\0")
          .update(files.get(file) ?? "");
      }
      if (!shell.includes("index.html")) {
        this.error("서비스 워커에 넣을 index.html이 빌드 결과에 없다");
      }
      // 서비스 워커 코드만 바뀌어도 새 껍데기로 받게 원본과 묶은 코드도 지문에 넣는다.
      const template = readFileSync(TEMPLATE, "utf8");
      const shareKeep = await bundleModule(SHARE_KEEP, SHARE_KEEP_NAME);
      const pushNotice = await bundleModule(PUSH_NOTICE, PUSH_NOTICE_NAME);
      hash
        .update(template)
        .update("\0")
        .update(shareKeep)
        .update("\0")
        .update(pushNotice);
      const urls = shell.map((file) => `/${file}`);
      const source = template
        .replace(
          '"__SHELL_VERSION__"',
          JSON.stringify(hash.digest("hex").slice(0, 16)),
        )
        .replace('"__SHELL_FILES__"', JSON.stringify(urls))
        .replace('"__SHARE_KEEP__"', () => shareKeep)
        .replace('"__PUSH_NOTICE__"', () => pushNotice);
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
