import { defineConfig, devices } from "@playwright/test";
import { WEB_ORIGIN } from "./e2e/settings";

const inCi = Boolean(process.env.CI);

// 브라우저 E2E는 숙소 고르기와 여행 관리, 장면 두 개와 접근성 점검 하나뿐이다(docs/workflow.md, 결정 0041, 0052, 0111).
export default defineConfig({
  testDir: "e2e",
  // Vitest의 *.test.ts와 섞이지 않게 끝 이름을 다르게 쓴다.
  testMatch: "*.e2e.ts",
  globalSetup: "./e2e/stack.ts",
  workers: 1,
  // 다시 돌려서 통과시키지 않는다. 가끔 실패하면 고칠 문제로 본다.
  retries: 0,
  forbidOnly: inCi,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: inCi
    ? [["list"], ["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: WEB_ORIGIN,
    viewport: { width: 1440, height: 900 },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
    // 빌드한 화면이라 서비스 워커(결정 0077)가 뜬다. 받아 둔 파일이 가짜로 바꾼 바깥 주소를 가리지 않게 막는다.
    serviceWorkers: "block",
    screenshot: "only-on-failure",
  },
});
