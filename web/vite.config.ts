import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { emojiLocales } from "./vite.emojiLocales.ts";
import { screenStyleGroups, screenStyleOrder } from "./vite.screenStyles.ts";
import { serviceWorker } from "./vite.serviceWorker.ts";

// 환경 변수는 저장소 루트의 .env 하나로 모은다. 브라우저에는 VITE_로 시작하는 값만 들어간다.
const envDir = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig(({ mode }) => {
  // 프록시 설정에만 쓴다. 브라우저 코드로는 들어가지 않는다.
  const env = loadEnv(mode, envDir, "REALTIME_");
  const realtimePort = env.REALTIME_PORT || "1234";

  // 화면, API, 실시간 서버를 한 출처 아래 둔다(결정 0014). 개발할 때는 이 프록시가 나머지를 넘긴다.
  // changeOrigin: false라서 Host 헤더가 localhost:5173 그대로 간다. API 서버가 로그인 리다이렉트 주소를 이 값으로 만든다.
  const api = { target: "http://localhost:8080", changeOrigin: false };

  return {
    // 빌드할 때만 서비스 워커(dist/sw.js)를 만든다(결정 0077). 개발 서버에는 없다.
    // 핀 페이지의 이모지 이름은 한국어와 영어만 빌드 결과에 낸다(결정 0110).
    plugins: [react(), emojiLocales(), screenStyleOrder(), serviceWorker()],
    envDir,
    build: {
      // 경로마다 자바스크립트는 나눠도 화면 CSS는 한 파일로 index.css 앞에 둔다(결정 0110).
      rolldownOptions: {
        output: { codeSplitting: { groups: screenStyleGroups } },
      },
    },
    server: {
      proxy: {
        "/api": api,
        "/oauth2": api,
        "/login/oauth2": api,
        // 경로를 바꾸지 않고 /realtime 그대로 넘긴다.
        "/realtime": { target: `ws://localhost:${realtimePort}`, ws: true },
      },
    },
    test: {
      // 순수 함수 테스트는 DOM 없이 돈다. 화면 테스트는 파일 첫 줄에 `// @vitest-environment jsdom`을 쓴다.
      environment: "node",
      // e2e/의 브라우저 테스트는 Playwright가 돌린다(`npm run e2e`).
      include: ["src/**/*.test.{ts,tsx}"],
      // 화면 테스트의 기다림과 테스트 사이 정리. 내용은 파일 안에 있다.
      setupFiles: ["src/test/setup.ts"],
    },
  };
});
