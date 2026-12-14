import { Server } from "@hocuspocus/server";
import type { Socket } from "node:net";
import * as Y from "yjs";
import type { RealtimeConfig } from "./config.js";
import type { DocumentStorage, TripSummary } from "./storage.js";
import {
  type Participant,
  tripDocumentName,
  verifyParticipantToken,
} from "./token.js";

/** WebSocket을 받는 경로. Vite와 Nginx가 이 경로를 바꾸지 않고 넘긴다(결정 0014). */
export const REALTIME_PATH = "/realtime";

/** 변경이 멈추고 이만큼 지나면 저장한다(ms). */
export const STORE_DEBOUNCE_MS = 2_000;

/** 계속 고쳐도 이만큼마다는 저장한다(ms). */
export const STORE_MAX_DEBOUNCE_MS = 10_000;

/** 연결마다 Hocuspocus context에 두는 값. 토큰에서 확인한 참여자다. */
export type RealtimeContext = Participant;

export interface ServerOptions {
  /** 시작 화면과 거절 로그를 끈다. 테스트에서 쓴다. */
  quiet?: boolean;
  /** SIGINT·SIGTERM을 받으면 연결을 정리하고 끝낸다. 테스트에서는 끈다. */
  stopOnSignals?: boolean;
}

/**
 * Hocuspocus 서버를 만든다. listen()은 부르는 쪽에서 한다.
 * 서버를 끝낼 때(destroy) 남은 문서를 저장한 뒤 storage를 닫는다.
 */
export function createRealtimeServer(
  config: Pick<RealtimeConfig, "port" | "jwtSecret">,
  storage: DocumentStorage,
  { quiet = false, stopOnSignals = true }: ServerOptions = {},
): Server<RealtimeContext> {
  const warn = quiet ? () => undefined : console.warn;

  return new Server<RealtimeContext>({
    name: "tripcanvas-realtime",
    port: config.port,
    quiet,
    stopOnSignals,
    debounce: STORE_DEBOUNCE_MS,
    maxDebounce: STORE_MAX_DEBOUNCE_MS,

    async onUpgrade({ request, socket }) {
      if (requestPath(request.url) === REALTIME_PATH) {
        return;
      }
      const rejected = socket as Socket;
      // 업그레이드 소켓에는 Node의 오류 처리기가 없다. 끊는 중 오류로 프로세스가 죽지 않게 한다.
      rejected.on("error", () => {
        rejected.destroy();
      });
      rejected.end(
        "HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      // 값이 빈 거절은 Hocuspocus가 "업그레이드하지 않는다"로 받는다(Server.setupHttpUpgrade).
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },

    async onAuthenticate({ token, documentName, connectionConfig }) {
      let participant: Participant;
      try {
        participant = await verifyParticipantToken(token, config.jwtSecret);
      } catch (error) {
        warn(`토큰을 거절했다 (${documentName}): ${errorMessage(error)}`);
        throw new ConnectionRejected();
      }
      if (documentName !== tripDocumentName(participant.tripId)) {
        warn(
          `토큰의 여행과 문서가 다르다 (${documentName}, 참여자 ${participant.participantId})`,
        );
        throw new ConnectionRejected();
      }
      connectionConfig.readOnly = participant.role === "VIEW";
      // 돌려준 값은 이 연결의 context에 들어간다.
      return participant;
    },

    async onLoadDocument({ documentName }) {
      return (await storage.load(documentName)) ?? undefined;
    },

    async onStoreDocument({ documentName, document }) {
      await storage.store(
        documentName,
        Y.encodeStateAsUpdate(document),
        tripSummaryOf(documentName, document),
      );
    },

    async onDestroy() {
      await storage.close();
    },
  });
}

/** 여행 문서면 핀 수를 센다(결정 0010). 여행 문서가 아니면 null이다. */
export function tripSummaryOf(
  documentName: string,
  document: Y.Doc,
): TripSummary | null {
  const prefix = tripDocumentName("");
  if (!documentName.startsWith(prefix)) {
    return null;
  }
  return {
    tripId: documentName.slice(prefix.length),
    pinCount: document.getMap("pins").size,
  };
}

/**
 * 연결 거절. 공급자는 이유 `permission-denied`를 받는다(authenticationFailed).
 * message를 비워 둔다. Hocuspocus는 message가 있는 오류를 토큰 내용까지 통째로 로그에 남기기 때문이다.
 * 거절 이유는 onAuthenticate가 한 줄로 남긴다.
 */
class ConnectionRejected extends Error {
  readonly reason = "permission-denied";

  constructor() {
    super("");
    this.name = "ConnectionRejected";
  }
}

/** 요청 주소의 경로. 읽을 수 없는 주소면 빈 문자열이다(거절된다). */
function requestPath(url: string | undefined): string {
  try {
    return new URL(url ?? "/", "http://localhost").pathname;
  } catch {
    return "";
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
