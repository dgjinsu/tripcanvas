import { POSTGRES as E2E_POSTGRES } from "../e2e/settings.ts";

// 성능 재기가 쓰는 포트와 크기. 개발 DB와 루트 .env의 비밀 값은 쓰지 않는다. 지도 키(VITE_KAKAO_JS_KEY)만 읽는다.

export const PORTS = {
  // 카카오 지도는 등록한 주소(localhost:5173)에서만 뜬다. 개발 서버를 끄고 돌린다.
  web: 5173,
  api: 8092,
  realtime: 1242,
  kakaoLocal: 8192,
  postgres: 5446,
} as const;

export const WEB_ORIGIN = `http://localhost:${PORTS.web}`;

export const POSTGRES = {
  ...E2E_POSTGRES,
  container: "tripcanvas-perf-postgres",
} as const;

/** 진짜 카카오 지도에 잰다. `PERF_MAP=fake`면 키 없이 E2E의 가짜 지도를 쓴다. 가짜는 지도가 그리는 시간을 모른다 */
export const FAKE_MAP = process.env.PERF_MAP === "fake";
/** `PERF_WEB=dev`면 운영 빌드 대신 개발 서버를 띄운다 */
export const WEB_MODE = process.env.PERF_WEB === "dev" ? "dev" : "preview";
/** 장면마다 되풀이하는 횟수. 가운데 값을 쓴다 */
export const REPEAT = Number(process.env.PERF_REPEAT ?? 5);
/** 결과 파일 이름. `results/{이름}.json` */
export const RESULT_NAME = process.env.PERF_NAME ?? "latest";

/** 가짜 카카오 로컬 서버가 답을 늦추는 시간. 진짜 검색 한 번에 걸리는 시간에 맞췄다 */
export const KAKAO_DELAY_MS = 60;

export const PIN_COUNT = 300;
/** 화면을 재는 기기 말고 접속한 기기 수. 합쳐서 10대다 */
export const BOT_COUNT = 9;
