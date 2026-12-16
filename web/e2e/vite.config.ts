import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig, type ProxyOptions } from "vite";
import base from "../vite.config.ts";
import { LOOPBACK, PORTS } from "./settings.ts";

// E2E용 화면 설정. 개발 설정(../vite.config.ts)의 플러그인과 프록시 경로를 그대로 쓰고 포트만 바꾼다.
// 운영처럼 빌드한 화면을 `vite preview`로 내준다. 개발 서버의 첫 최적화와 새로고침에 테스트가 흔들리지 않는다.

const WEB_DIR = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig((env) => {
  const config = base(env);
  const proxy = Object.fromEntries(
    Object.entries(config.server?.proxy ?? {}).map(
      ([path, value]): [string, ProxyOptions] => {
        const options = typeof value === "string" ? {} : value;
        const target = options.ws
          ? `ws://${LOOPBACK}:${PORTS.realtime}`
          : `http://${LOOPBACK}:${PORTS.api}`;
        return [path, { ...options, target }];
      },
    ),
  );
  return mergeConfig(config, {
    root: WEB_DIR,
    // 루트 .env를 읽지 않는다. VITE_ 값은 stack.ts가 환경 변수로 준다.
    envDir: false,
    // 진짜 dist/를 가짜 키가 박힌 결과로 덮지 않는다.
    build: { outDir: "node_modules/.tmp/e2e-dist", emptyOutDir: true },
    preview: { port: PORTS.web, strictPort: true, proxy },
  });
});
