import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // 환경 변수는 저장소 루트의 .env 하나로 모은다. 브라우저에는 VITE_로 시작하는 값만 들어간다.
  envDir: fileURLToPath(new URL("..", import.meta.url)),
  test: {
    // Yjs 로직(src/collab)은 DOM 없이 돈다. 화면 테스트에 DOM이 필요해지면 그 파일에서만 바꾼다.
    environment: "node",
  },
});
