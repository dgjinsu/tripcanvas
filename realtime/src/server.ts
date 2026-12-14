import { Server } from "@hocuspocus/server";
import type { RealtimeConfig } from "./config.js";

export interface ServerOptions {
  /** 시작 화면 로그를 끈다. 테스트에서 쓴다. */
  quiet?: boolean;
  /** SIGINT·SIGTERM을 받으면 연결을 정리하고 끝낸다. 테스트에서는 끈다. */
  stopOnSignals?: boolean;
}

/**
 * Hocuspocus 서버를 만든다. listen()은 부르는 쪽에서 한다.
 * 토큰 확인과 PostgreSQL 저장은 아직 없다(#8).
 */
export function createRealtimeServer(
  config: RealtimeConfig,
  { quiet = false, stopOnSignals = true }: ServerOptions = {},
): Server {
  return new Server({
    name: "tripcanvas-realtime",
    port: config.port,
    quiet,
    stopOnSignals,
  });
}
