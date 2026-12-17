// E2E가 쓰는 포트와 가짜 값. 개발 서버(5173, 8080, 1234)와 개발 DB와 겹치지 않는다.
// 루트 .env를 읽지 않는다. 진짜 키가 없어도 돌고, 있어도 쓰지 않는다.

/** 서버는 모두 이 주소에서만 부른다. localhost는 IPv6로 풀릴 수 있다 */
export const LOOPBACK = "127.0.0.1";

export interface StackPorts {
  web: number;
  api: number;
  realtime: number;
  kakao: number;
  postgres: number;
}

export interface Postgres {
  container: string;
  image: string;
  database: string;
  user: string;
  password: string;
}

export const PORTS = {
  web: 5177,
  api: 8094,
  realtime: 1244,
  kakao: 8194,
  postgres: 5444,
} as const satisfies StackPorts;

/** 브라우저가 여는 주소. IP로 열면 보안 컨텍스트가 아니라 crypto.randomUUID()가 없다 */
export const WEB_ORIGIN = `http://localhost:${PORTS.web}`;

export const POSTGRES = {
  container: "tripcanvas-e2e-postgres",
  // infra/docker-compose.yml과 같은 이미지다. 바꾸면 같이 바꾼다.
  image: "postgres:18-alpine",
  database: "tripcanvas_e2e",
  user: "tripcanvas_e2e",
  password: "e2e-only",
} as const satisfies Postgres;

/** API 서버와 실시간 서버가 함께 쓰는 참여자 토큰 서명 키. 이 테스트에서만 쓴다 */
export const JWT_SECRET = "e2e-only-jwt-secret-not-for-real-use-0001";

/** 가짜 지도 SDK와 가짜 카카오 서버를 부르는 데만 쓴다 */
export const KAKAO_JS_KEY = "e2e-fake-js-key";
export const KAKAO_REST_API_KEY = "e2e-fake-rest-key";
export const KAKAO_CLIENT_SECRET = "e2e-fake-client-secret";
