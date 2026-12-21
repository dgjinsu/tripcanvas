import { fileURLToPath } from "node:url";
import { KAKAO_JS_KEY } from "../e2e/settings";
import { startStack } from "../e2e/stack";
import {
  FAKE_MAP,
  KAKAO_DELAY_MS,
  PORTS,
  POSTGRES,
  WEB_MODE,
} from "./settings";
import { PERF_PLACES } from "./trip";

/** Playwright의 globalSetup. E2E와 같은 서버들을 다른 포트와 컨테이너로 띄운다 */
export default function startPerfStack() {
  return startStack({
    ports: PORTS,
    postgres: POSTGRES,
    viteConfig: fileURLToPath(new URL("vite.config.ts", import.meta.url)),
    web: WEB_MODE,
    webEnv: FAKE_MAP ? { VITE_KAKAO_JS_KEY: KAKAO_JS_KEY } : {},
    kakaoPlaces: { places: PERF_PLACES, delayMs: KAKAO_DELAY_MS },
  });
}
