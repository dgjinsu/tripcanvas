import { defineConfig } from "@playwright/test";
import { WEB_ORIGIN } from "./settings";

// 성능 재기(`npm run perf`). 통과와 실패를 가르는 테스트가 아니라 숫자를 적는 도구라 CI에서 돌리지 않는다.
export default defineConfig({
  testDir: ".",
  testMatch: "*.perf.ts",
  globalSetup: "./stack.ts",
  workers: 1,
  retries: 0,
  timeout: 15 * 60_000,
  expect: { timeout: 30_000 },
  reporter: [["list"]],
  outputDir: "../test-results/perf",
  use: {
    baseURL: WEB_ORIGIN,
    // headless shell은 GPU 없이 그려 프레임이 실제와 다르다. 온전한 크로미움을 창 없이 띄운다.
    channel: process.env.PERF_CHANNEL ?? "chromium",
    launchOptions: { args: ["--enable-gpu", "--ignore-gpu-blocklist"] },
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "off",
  },
});
