import { defineConfig } from "vite";
import { stackViteConfig } from "../e2e/vite.config.ts";
import { PORTS } from "./settings.ts";

// 성능 재기용 화면 설정. 루트 .env의 VITE_KAKAO_JS_KEY로 진짜 카카오 지도를 띄운다.
// 진짜 dist/는 건드리지 않는다.
export default defineConfig((env) =>
  stackViteConfig(env, PORTS, {
    build: { outDir: "node_modules/.tmp/perf-dist", emptyOutDir: true },
  }),
);
