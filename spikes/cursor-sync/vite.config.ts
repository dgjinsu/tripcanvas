import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // 저장소 루트의 .env에서 VITE_KAKAO_JS_KEY를 읽는다.
  envDir: "../..",
  server: {
    // 카카오 개발자 콘솔에 등록한 주소와 같아야 지도가 뜬다.
    port: 5173,
    strictPort: true,
  },
});
