import { type Connection, type Hocuspocus, Server } from "@hocuspocus/server";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import * as Y from "yjs";
import type { ParticipantAccess } from "./access.js";
import type { RealtimeConfig } from "./config.js";
import {
  asksForAll,
  DEFAULT_LIMITS,
  DocumentCounter,
  dropExtraStates,
  guardSockets,
  isSameOrigin,
  OpenSockets,
  type RealtimeLimits,
  safeName,
} from "./limits.js";
import type { DocumentStorage, TripSummary } from "./storage.js";
import {
  canOpenDocument,
  type Participant,
  tripDocumentName,
  verifyParticipantToken,
} from "./token.js";

/** WebSocket을 받는 경로. Vite와 Nginx가 이 경로를 바꾸지 않고 넘긴다(결정 0014). */
export const REALTIME_PATH = "/realtime";

/**
 * 연결을 거절할 때 공급자가 받는 이유(`authenticationFailed`의 `reason`).
 * - `permission-denied`: 토큰이 틀렸거나 만료됐거나 다른 여행의 문서다. 토큰 문제에만 쓴다.
 * - `document-unavailable`: 토큰은 맞지만 서버가 문서를 열지 못했다(DB에서 못 읽었거나 저장본이 깨졌다).
 *   DB 장애면 잠시 뒤 다시 연결하면 된다. 저장본이 깨졌으면 다시 연결해도 낫지 않는다.
 *
 * 참여자를 내보냈거나 여행을 지웠을 때도 `permission-denied`다(결정 0036). 화면은 토큰을 버리고 다시 찾는다.
 *
 * Hocuspocus는 연결 중에 reason 없이 던진 오류를 모두 `permission-denied`로 보낸다.
 * 그래서 연결 중에 던지는 오류는 모두 이유를 단 `ConnectionRejected`로 바꿔 던진다.
 */
export const REJECT_REASON = {
  permissionDenied: "permission-denied",
  documentUnavailable: "document-unavailable",
} as const;

export interface StoreTiming {
  /** 변경이 멈추고 이만큼 지나면 저장한다(ms). */
  debounceMs: number;
  /** 계속 고쳐도 이만큼마다는 저장한다(ms). */
  maxDebounceMs: number;
  /** 저장·읽기가 실패하면 처음에 이만큼 기다렸다 다시 한다(ms). 실패할 때마다 두 배로 늘린다. */
  retryInitialMs: number;
  /** 다시 하기 전에 기다리는 가장 긴 시간(ms). */
  retryMaxMs: number;
  /** 문서 읽기를 몇 번까지 해 보는가. 저장은 성공할 때까지 한다. */
  loadAttempts: number;
}

export const DEFAULT_TIMING: StoreTiming = {
  debounceMs: 2_000,
  maxDebounceMs: 10_000,
  retryInitialMs: 1_000,
  retryMaxMs: 10_000,
  loadAttempts: 4,
};

/** 연결마다 Hocuspocus context에 두는 값. 토큰에서 확인한 참여자다. */
export type RealtimeContext = Participant;

export interface ServerOptions {
  /** 시작 화면과 로그를 끈다. 테스트에서 쓴다. */
  quiet?: boolean;
  /** SIGINT·SIGTERM을 받으면 연결을 정리하고 끝낸다. 테스트에서는 끈다. */
  stopOnSignals?: boolean;
  /** 저장 간격과 다시 하기 간격. 테스트에서 줄인다. */
  timing?: Partial<StoreTiming>;
  /** 한 사람이 서버를 멈추지 못하게 두는 상한(결정 0051). 테스트에서 줄인다. */
  limits?: Partial<RealtimeLimits>;
  /** 서버를 끝낼 때 storage를 닫기 전에 부른다. 접근 알림 듣기를 닫는다. */
  beforeClose?: () => Promise<void>;
}

/**
 * Hocuspocus 서버를 만든다. listen()은 부르는 쪽에서 한다.
 * 서버를 끝낼 때(destroy) 남은 문서를 저장한 뒤 storage를 닫는다.
 * 연결마다 토큰 서명을 확인한 뒤 `access`로 참여자가 아직 여행에 있는지 본다(결정 0036).
 */
export function createRealtimeServer(
  config: Pick<RealtimeConfig, "port" | "jwtSecret">,
  storage: DocumentStorage,
  access: ParticipantAccess,
  {
    quiet = false,
    stopOnSignals = true,
    timing = {},
    limits: limitOverrides = {},
    beforeClose,
  }: ServerOptions = {},
): Server<RealtimeContext> {
  const {
    debounceMs,
    maxDebounceMs,
    retryInitialMs,
    retryMaxMs,
    loadAttempts,
  } = { ...DEFAULT_TIMING, ...timing };
  const limits = { ...DEFAULT_LIMITS, ...limitOverrides };
  const openDocuments = new DocumentCounter(limits.maxDocumentsPerSocket);
  const noop = () => undefined;
  const warn = quiet ? noop : console.warn;
  const logError = quiet ? noop : console.error;
  const openSockets = new OpenSockets(limits, warn);
  const retryDelay = (attempt: number) =>
    Math.min(retryInitialMs * 2 ** (attempt - 1), retryMaxMs);
  // 문서마다 마지막으로 저장에 성공한 내용의 지문. DB가 끊긴 동안 쌓인 저장이 같은 내용을 거듭 쓰지 않게 한다.
  // 상태 벡터는 지우기를 담지 않아서 쓰지 않는다. 핀을 지운 변경을 건너뛰게 된다.
  const storedFingerprints = new Map<string, string>();
  // 서버를 끝내는 중에 저장하지 못한 문서. 쌓인 저장마다 다시 해서 끝나는 시간이 늘지 않게 한다.
  const failedWhileShuttingDown = new Set<string>();

  /** 저장본을 읽는다. DB가 잠깐 끊긴 정도는 몇 번 다시 해서 넘긴다. 그래도 안 되면 토큰 거절과 다른 이유로 거절한다. */
  async function loadState(documentName: string): Promise<Uint8Array | null> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await storage.load(documentName);
      } catch (error) {
        if (attempt >= loadAttempts) {
          logError(
            `문서를 읽지 못해 연결을 거절했다 (${documentName}): ${errorMessage(error)}`,
          );
          throw new ConnectionRejected(REJECT_REASON.documentUnavailable);
        }
        warn(
          `문서를 읽지 못해 다시 한다 (${documentName}, ${String(attempt)}번째): ${errorMessage(error)}`,
        );
        await sleep(retryDelay(attempt));
      }
    }
  }

  const server = new Server<RealtimeContext>({
    name: "tripcanvas-realtime",
    port: config.port,
    quiet,
    stopOnSignals,
    debounce: debounceMs,
    maxDebounce: maxDebounceMs,
    authenticationTimeout: limits.authenticationTimeoutMs,
    websocketOptions: { maxPayload: limits.maxMessageBytes },

    async onUpgrade({ request, socket: duplex }) {
      const socket = duplex as Socket;
      const refusal = upgradeRefusal(request, openSockets.size, limits);
      if (refusal === null) {
        openSockets.add(request, socket);
        return;
      }
      if (refusal !== NOT_FOUND) {
        warn(`업그레이드를 거절했다: ${refusal}`);
      }
      // 업그레이드 소켓에는 Node의 오류 처리기가 없다. 끊는 중 오류로 프로세스가 죽지 않게 한다.
      socket.on("error", () => {
        socket.destroy();
      });
      socket.write(
        `HTTP/1.1 ${refusal}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
      // 응답을 다 보내면 저쪽이 닫지 않아도 끊는다.
      socket.destroySoon();
      // 값이 빈 거절은 Hocuspocus가 "업그레이드하지 않는다"로 받는다(Server.setupHttpUpgrade).
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject();
    },

    async onAuthenticate({
      token,
      documentName,
      connectionConfig,
      requestHeaders,
    }) {
      let participant: Participant;
      try {
        participant = await verifyParticipantToken(token, config.jwtSecret);
      } catch (error) {
        // 키는 시작할 때 확인했으니 여기서 나는 오류는 모두 토큰 문제다.
        warn(
          `토큰을 거절했다 (${safeName(documentName)}): ${errorMessage(error)}`,
        );
        throw new ConnectionRejected(REJECT_REASON.permissionDenied);
      }
      if (!canOpenDocument(documentName, participant)) {
        warn(
          `토큰으로 열 수 없는 문서다 (${safeName(documentName)}, 참여자 ${participant.participantId})`,
        );
        throw new ConnectionRejected(REJECT_REASON.permissionDenied);
      }
      let active: boolean;
      try {
        active = await access.isActive(
          participant.participantId,
          participant.tripId,
        );
      } catch (error) {
        // 토큰과 관계없는 실패다. 토큰을 버리게 하지 않는다(결정 0015).
        logError(
          `참여자를 확인하지 못해 연결을 거절했다 (${documentName}): ${errorMessage(error)}`,
        );
        throw new ConnectionRejected(REJECT_REASON.documentUnavailable);
      }
      if (!active) {
        warn(
          `내보냈거나 없는 참여자다 (${documentName}, 참여자 ${participant.participantId})`,
        );
        throw new ConnectionRejected(REJECT_REASON.permissionDenied);
      }
      openSockets.markLoggedIn(requestHeaders);
      connectionConfig.readOnly = participant.role === "VIEW";
      // 돌려준 값은 이 연결의 context에 들어간다.
      return participant;
    },

    async connected({ context, connection, documentName }) {
      if (!openDocuments.add(connection)) {
        warn(
          `소켓 하나로 문서를 너무 많이 열어 닫았다 (참여자 ${context.participantId})`,
        );
        return;
      }
      // 확인한 뒤 연결이 붙기 전에 내보냈으면 그 알림은 이 연결을 보지 못했다. 붙은 뒤 한 번 더 본다.
      // 여기서부터 온 알림은 이 연결을 찾는다(recheckConnections).
      try {
        if (!(await access.isActive(context.participantId, context.tripId))) {
          warn(
            `연결하는 사이 내보낸 참여자라 닫았다 (${documentName}, 참여자 ${context.participantId})`,
          );
          connection.close(REVOKED_CLOSE);
        }
      } catch (error) {
        // 그사이 내보낸 알림은 이 연결을 보지 못했을 수 있다. 다음 알림이 언제 올지 모르니 닫는다.
        // 이유가 document-unavailable이라 화면은 토큰을 지키고 다시 들어온다. 그때 다시 본다.
        warn(
          `연결한 뒤 참여자를 다시 확인하지 못해 닫았다 (${documentName}): ${errorMessage(error)}`,
        );
        connection.close(RECHECK_FAILED_CLOSE);
      }
    },

    beforeHandleMessage({ connection, requestHeaders, update }) {
      if (asksForAll(update) && !openSockets.canSendAll(requestHeaders)) {
        // 소켓은 이미 끊겼다. 문서 연결도 바로 닫아 답을 더 보내지 않는다. 먼저 온 변경은 그대로 적용된다.
        connection.close();
      }
      return Promise.resolve();
    },

    beforeHandleAwareness({ document, connection, states }) {
      // 서버가 스스로 바꾼 접속 상태에는 연결이 없다.
      if (connection !== undefined) {
        dropExtraStates(
          document.getClients(connection),
          states,
          limits.maxAwarenessStates,
        );
      }
      return Promise.resolve();
    },

    async onLoadDocument({ documentName, document }) {
      // 여기서 나가는 오류에는 모두 이유를 단다. 토큰은 이미 확인했으니 무엇이든 document-unavailable이다.
      try {
        const state = await loadState(documentName);
        // 불러온 상태는 여기서 적용한다. Hocuspocus에 돌려주면 이 hook 밖에서 적용해서,
        // 저장본이 깨져 던진 오류가 이유 없이 나가 permission-denied가 된다.
        // 반쯤 적용하고 던져도 Hocuspocus가 이 문서를 버린다. 연결을 붙이지도, 저장하지도 않는다.
        if (state !== null) {
          Y.applyUpdate(document, state);
        }
      } catch (error) {
        if (error instanceof ConnectionRejected) {
          throw error;
        }
        logError(
          `문서를 열지 못해 연결을 거절했다. 저장본이 깨졌을 수 있다 (${documentName}): ${errorMessage(error)}`,
        );
        throw new ConnectionRejected(REJECT_REASON.documentUnavailable);
      }
    },

    async onStoreDocument({ documentName, document, instance }) {
      // 실패하면 성공할 때까지 다시 한다. 그동안 저장 잠금을 쥐고 있어서 문서가 메모리에서 내려가지 않는다.
      // Hocuspocus는 실패한 저장을 서버를 끝낼 때만 다시 하고, 그 전에 마지막 연결이 끊기면 문서를 내려 버린다.
      for (let attempt = 1; ; attempt += 1) {
        if (
          instance.isShuttingDown &&
          failedWhileShuttingDown.has(documentName)
        ) {
          throw new Error(
            `서버를 끝내는 중에 이미 저장하지 못해 다시 하지 않는다 (${documentName})`,
          );
        }
        // 매번 지금 상태를 다시 읽는다. 기다리는 동안 들어온 변경도 함께 저장한다.
        const state = Y.encodeStateAsUpdate(document);
        const fingerprint = createHash("sha256").update(state).digest("base64");
        if (storedFingerprints.get(documentName) === fingerprint) {
          return;
        }
        try {
          await storage.store(
            documentName,
            state,
            tripSummaryOf(documentName, document),
          );
          storedFingerprints.set(documentName, fingerprint);
          return;
        } catch (error) {
          // 서버를 끝내는 중이면 더 기다리지 않는다. Hocuspocus가 로그를 남기고 문서를 내린다.
          if (instance.isShuttingDown) {
            failedWhileShuttingDown.add(documentName);
            throw error;
          }
          const delay = retryDelay(attempt);
          logError(
            `저장하지 못해 ${String(delay)}ms 뒤 다시 한다 (${documentName}): ${errorMessage(error)}`,
          );
          await sleepUnlessShuttingDown(instance, delay);
        }
      }
    },

    afterUnloadDocument({ documentName }) {
      storedFingerprints.delete(documentName);
      failedWhileShuttingDown.delete(documentName);
      return Promise.resolve();
    },

    async onDestroy() {
      openSockets.stop();
      try {
        await beforeClose?.();
      } finally {
        await storage.close();
      }
    },
  });
  guardSockets(server.hocuspocus, limits, openSockets, warn);
  return server;
}

const NOT_FOUND = "404 Not Found";

/** 업그레이드를 거절할 상태 줄. 받아도 되면 null이다. */
function upgradeRefusal(
  request: IncomingMessage,
  openSockets: number,
  limits: RealtimeLimits,
): string | null {
  if (requestPath(request.url) !== REALTIME_PATH) {
    return NOT_FOUND;
  }
  if (!isSameOrigin(request.headers.origin, request.headers.host)) {
    return "403 Forbidden";
  }
  if (openSockets >= limits.maxSockets) {
    return "503 Service Unavailable";
  }
  return null;
}

/** 참여자를 다시 확인하지 못해 닫을 때 쓴다. 화면은 토큰을 지키고 다시 들어온다. */
export const RECHECK_FAILED_CLOSE = {
  code: 4503,
  reason: REJECT_REASON.documentUnavailable,
};

/** 내보낸 참여자의 연결을 닫을 때 보내는 이유. 화면은 문서 연결이 닫히면 다시 인증하고, 그때 거절된다. */
export const REVOKED_CLOSE = {
  code: 4403,
  reason: REJECT_REASON.permissionDenied,
} as const;

/**
 * 열린 연결의 참여자가 아직 여행에 있는지 다시 보고, 없으면 그 사람의 연결을 모두 닫는다(결정 0036).
 * `tripId`를 주면 그 여행의 여행 문서와 핀 페이지 연결만 본다. null이면 모든 연결을 본다.
 * 참여자마다 한 번만 묻는다. 묻다 실패하면 닫는다. 다시 연결할 때 본다.
 * 닫은 연결 수를 돌려준다.
 */
export async function recheckConnections(
  instance: Hocuspocus<RealtimeContext>,
  access: ParticipantAccess,
  tripId: string | null,
  log: (message: string) => void = console.error,
): Promise<number> {
  const byParticipant = new Map<string, Connection<RealtimeContext>[]>();
  for (const document of instance.documents.values()) {
    for (const connection of document.getConnections() as Connection<RealtimeContext>[]) {
      const context = connection.context as RealtimeContext | undefined;
      if (context === undefined) {
        continue;
      }
      if (tripId !== null && context.tripId !== tripId) {
        continue;
      }
      const key = `${context.tripId}:${context.participantId}`;
      const list = byParticipant.get(key);
      if (list === undefined) {
        byParticipant.set(key, [connection]);
      } else {
        list.push(connection);
      }
    }
  }
  let closed = 0;
  for (const connections of byParticipant.values()) {
    const first = connections[0];
    if (first === undefined) {
      continue;
    }
    const { participantId, tripId: trip } = first.context;
    let active: boolean;
    try {
      active = await access.isActive(participantId, trip);
    } catch (error) {
      // 내보낸 사람일 수 있다. 다음 알림을 기다리지 않고 닫는다. 다시 들어올 때 onAuthenticate가 본다.
      log(
        `참여자를 다시 확인하지 못해 닫았다 (여행 ${trip}, 참여자 ${participantId}): ${errorMessage(error)}`,
      );
      for (const connection of connections) {
        connection.close(RECHECK_FAILED_CLOSE);
      }
      continue;
    }
    if (active) {
      continue;
    }
    for (const connection of connections) {
      connection.close(REVOKED_CLOSE);
      closed += 1;
    }
  }
  return closed;
}

/**
 * 참여자 목록이 바뀌었다고 화면에 알리는 상태 없는 메시지(결정 0091).
 * 화면(`web/src/realtime/serverNotice.ts`)과 같은 모양이다. 바꾸면 화면도 같이 고친다.
 */
export const PARTICIPANTS_CHANGED = JSON.stringify({ type: "participants" });

/**
 * 여행 문서 연결에 참여자 목록이 바뀌었다고 알린다(결정 0091). 받은 화면은 참여자 목록을 다시 받는다.
 * `tripId`를 주면 그 여행 문서에만, null이면 모든 여행 문서에 보낸다. 핀 페이지에는 보내지 않는다.
 * 알린 여행 문서 수를 돌려준다.
 */
export function announceParticipantsChanged(
  instance: Hocuspocus<RealtimeContext>,
  tripId: string | null,
): number {
  const prefix = tripDocumentName("");
  let announced = 0;
  for (const [name, document] of instance.documents) {
    const matches =
      tripId === null
        ? name.startsWith(prefix)
        : name === tripDocumentName(tripId);
    if (matches && document.getConnectionsCount() > 0) {
      document.broadcastStateless(PARTICIPANTS_CHANGED);
      announced += 1;
    }
  }
  return announced;
}

/**
 * API 서버의 접근 알림을 받았을 때 한다(결정 0036, 0085, 0091).
 * 먼저 빠진 사람의 연결을 닫고(`recheckConnections`), 남은 여행 문서 연결에 참여자 목록이 바뀌었다고 알린다.
 * 닫은 연결은 문서에서 빠져서 알림을 받지 않는다.
 * `tripId`가 null이면 알림 연결을 다시 열었다는 뜻이다. 끊긴 사이 놓친 알림이 있을 수 있어 모든 여행 문서에 알린다.
 * 탭을 닫거나 연결이 끊긴 것은 알림이 아니라서 화면이 목록을 다시 받지 않는다.
 */
export async function handleAccessNotice(
  instance: Hocuspocus<RealtimeContext>,
  access: ParticipantAccess,
  tripId: string | null,
  log: (message: string) => void = console.error,
): Promise<void> {
  try {
    await recheckConnections(instance, access, tripId, log);
  } finally {
    announceParticipantsChanged(instance, tripId);
  }
}

/**
 * 여행 문서면 핀 수를 센다(결정 0010). 여행 문서가 아니면 null이다.
 * 투표로 정할 자리는 장소가 아니라서 세지 않는다(결정 0062).
 * 지운 장소 기록(`deletedPins`, 결정 0078)은 `pins` 밖에 있어서 세지 않는다.
 */
export function tripSummaryOf(
  documentName: string,
  document: Y.Doc,
): TripSummary | null {
  const prefix = tripDocumentName("");
  if (!documentName.startsWith(prefix)) {
    return null;
  }
  let pinCount = 0;
  for (const pin of document.getMap<unknown>("pins").values()) {
    if (!(pin instanceof Y.Map && pin.get("slot") === true)) {
      pinCount += 1;
    }
  }
  return { tripId: documentName.slice(prefix.length), pinCount };
}

/**
 * 연결 거절. 공급자는 `reason`을 `authenticationFailed`로 받는다.
 * message를 비워 둔다. Hocuspocus는 message가 있는 오류를 토큰 내용까지 통째로 로그에 남기기 때문이다.
 * 거절 이유는 거절한 곳에서 한 줄로 남긴다.
 */
class ConnectionRejected extends Error {
  constructor(readonly reason: string) {
    super("");
    this.name = "ConnectionRejected";
  }
}

/** 서버를 끝내기 시작하면 일찍 깬다. */
async function sleepUnlessShuttingDown(
  instance: Hocuspocus,
  ms: number,
): Promise<void> {
  const until = Date.now() + ms;
  while (!instance.isShuttingDown && Date.now() < until) {
    await sleep(Math.min(100, until - Date.now()));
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

/** 로그에 남길 오류 설명. 무엇을 받아도 던지지 않는다(거절 이유를 다는 catch 안에서 부른다). */
function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  try {
    return String(error);
  } catch {
    return "설명할 수 없는 오류";
  }
}
