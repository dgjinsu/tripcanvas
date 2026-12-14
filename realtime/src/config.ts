export interface PostgresConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}

export interface RealtimeConfig {
  port: number;
  /** 참여자 토큰(HS256)의 서명 키. `JWT_SECRET` 문자열의 UTF-8 바이트다. */
  jwtSecret: Uint8Array;
  postgres: PostgresConfig;
}

export const DEFAULT_PORT = 1234;

/** HS256 키는 32바이트 이상이어야 한다(결정 0014). */
export const MIN_JWT_SECRET_BYTES = 32;

/** 환경 변수에서 실시간 서버 설정을 읽는다. 빠진 값이 있으면 멈춘다. */
export function readConfig(
  env: NodeJS.ProcessEnv = process.env,
): RealtimeConfig {
  return {
    port: parsePort("REALTIME_PORT", env.REALTIME_PORT, DEFAULT_PORT),
    jwtSecret: parseJwtSecret(env.JWT_SECRET),
    postgres: {
      host: required("POSTGRES_HOST", env.POSTGRES_HOST),
      port: parsePort("POSTGRES_PORT", env.POSTGRES_PORT, 5432),
      database: required("POSTGRES_DB", env.POSTGRES_DB),
      user: required("POSTGRES_USER", env.POSTGRES_USER),
      password: required("POSTGRES_PASSWORD", env.POSTGRES_PASSWORD),
    },
  };
}

function required(name: string, value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name}가 비어 있다. 루트 .env에 넣는다`);
  }
  return value;
}

function parseJwtSecret(value: string | undefined): Uint8Array {
  const bytes = new TextEncoder().encode(required("JWT_SECRET", value));
  if (bytes.length < MIN_JWT_SECRET_BYTES) {
    throw new Error(
      `JWT_SECRET은 ${String(MIN_JWT_SECRET_BYTES)}바이트 이상이어야 한다: 지금 ${String(bytes.length)}바이트`,
    );
  }
  return bytes;
}

function parsePort(
  name: string,
  value: string | undefined,
  fallback: number,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`${name}는 0 ~ 65535 사이 정수여야 한다: ${value}`);
  }
  return port;
}
