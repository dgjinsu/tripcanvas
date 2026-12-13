export interface RealtimeConfig {
  port: number;
}

export const DEFAULT_PORT = 1234;

/** 환경 변수에서 실시간 서버 설정을 읽는다. */
export function readConfig(
  env: NodeJS.ProcessEnv = process.env,
): RealtimeConfig {
  return { port: parsePort(env.REALTIME_PORT) };
}

function parsePort(value: string | undefined): number {
  if (value === undefined || value.trim() === "") {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`REALTIME_PORT는 0 ~ 65535 사이 정수여야 한다: ${value}`);
  }
  return port;
}
