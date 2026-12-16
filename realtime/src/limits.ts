import type { Connection, Hocuspocus } from "@hocuspocus/server";
import * as decoding from "lib0/decoding";
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Socket } from "node:net";

/**
 * 한 사람이 서버를 멈추지 못하게 두는 상한(결정 0051).
 * 핀 300개와 10명이 쓰는 양보다 훨씬 넉넉하다. 넘는 것은 고장 난 화면이나 일부러 보내는 것뿐이다.
 */
export interface RealtimeLimits {
  /** 서버가 한꺼번에 여는 소켓 수. 넘으면 업그레이드를 503으로 거절한다. */
  maxSockets: number;
  /**
   * 토큰을 확인받기 전에 소켓 하나가 보내는 바이트 수. 넘으면 소켓을 끊는다.
   * 끊긴 동안 쌓인 변경이 이보다 많으면 한 번 더 끊긴다. 그다음 연결은 쌓인 것 없이 시작해 동기화로 맞춘다.
   */
  maxBytesBeforeLogin: number;
  /**
   * 메시지 하나의 크기(바이트). 넘으면 소켓을 닫는다.
   * 화면은 다시 연결하면 같은 변경을 또 보내서, 넘는 변경이 있는 문서는 다시 맞출 수 없다. 그래서 아주 넉넉히 둔다.
   */
  maxMessageBytes: number;
  /** 소켓 하나에 보내려고 쌓아 둔 바이트 수. 넘으면 소켓을 끊는다. 받지 않는 상대가 메모리를 채우지 못하게 한다. */
  maxBufferedBytes: number;
  /** 소켓을 열고 이 안에 토큰을 확인받지 못하면 닫는다(ms). */
  authenticationTimeoutMs: number;
  /** 소켓 하나로 한꺼번에 여는 문서 수. 화면은 문서마다 소켓을 따로 쓴다. */
  maxDocumentsPerSocket: number;
  /** 접속 상태 메시지 하나의 크기(바이트). 커서와 참여자 정보는 1KB를 넘지 않는다. */
  maxAwarenessBytes: number;
  /** 연결 하나가 띄우는 접속 상태 수. 화면은 하나만 띄운다. 넘는 것은 버린다. */
  maxAwarenessStates: number;
  /** 소켓 하나가 보내는 메시지 수. 화면은 커서를 초당 20번까지 보낸다. */
  messages: RateLimit;
  /** 소켓 하나가 보내는 바이트 수. */
  bytes: RateLimit;
  /** 소켓 하나가 보내는 토큰 수. 토큰마다 DB를 읽는다. */
  tokens: RateLimit;
  /** 소켓 하나가 문서 전체나 접속 상태 전체를 달라고 하는 수. 작은 요청에 큰 답이 나간다. 화면은 연결할 때 한 번 보낸다. */
  reads: RateLimit;
}

/** `burst`까지 한꺼번에 쓰고, 쓴 만큼 1초에 `perSecond`씩 다시 찬다. */
export interface RateLimit {
  burst: number;
  perSecond: number;
}

const MIB = 1024 * 1024;

export const DEFAULT_LIMITS: RealtimeLimits = {
  maxSockets: 1_000,
  maxBytesBeforeLogin: 256 * 1024,
  maxMessageBytes: 32 * MIB,
  maxBufferedBytes: 32 * MIB,
  authenticationTimeoutMs: 20_000,
  maxDocumentsPerSocket: 20,
  maxAwarenessBytes: 16 * 1024,
  maxAwarenessStates: 10,
  messages: { burst: 1_000, perSecond: 200 },
  // maxMessageBytes보다 커야 한다. 작으면 받아도 되는 메시지에서 끊긴다.
  bytes: { burst: 64 * MIB, perSecond: 2 * MIB },
  tokens: { burst: 60, perSecond: 1 },
  reads: { burst: 60, perSecond: 1 },
};

/** 상한을 넘어 소켓을 닫을 때 보내는 코드. 화면은 끊김으로 보고 잠시 뒤 다시 연결한다. */
export const LIMIT_CLOSE_CODE = 4429;

/**
 * 메시지의 주소(`{문서 이름}\0{세션 id}`)의 길이. 화면이 쓰는 가장 긴 주소는 100바이트쯤이다.
 * 서버가 보내는 모든 메시지에 이 주소가 붙고, 거절하면 로그에 남아서 길게 받지 않는다.
 */
export const MAX_ADDRESS_BYTES = 256;

// Hocuspocus의 메시지 종류(MessageType). 패키지가 값을 내보내지 않는다.
const SYNC_MESSAGE = 0;
const AWARENESS_MESSAGE = 1;
const AUTH_MESSAGE = 2;
const QUERY_AWARENESS_MESSAGE = 3;
const SYNC_REPLY_MESSAGE = 4;
// y-protocols의 동기화 단계. 1은 "내게 없는 것을 달라"다.
const SYNC_STEP_1 = 0;

/** 닫기를 보내고 이만큼 기다려도 안 닫히면 끊는다(ms). 닫기를 무시하고 계속 보내는 쪽을 막는다. */
const TERMINATE_AFTER_MS = 2_000;

/** 쓰면 줄고 시간이 지나면 다시 차는 통. */
export class RateBucket {
  private left: number;
  private at: number;

  constructor(
    private readonly limit: RateLimit,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.left = limit.burst;
    this.at = now();
  }

  /** `amount`만큼 쓴다. 남은 것이 모자라면 쓰지 않고 false다. */
  spend(amount: number): boolean {
    const now = this.now();
    this.left = Math.min(
      this.limit.burst,
      this.left + ((now - this.at) / 1000) * this.limit.perSecond,
    );
    this.at = now;
    if (amount > this.left) {
      return false;
    }
    this.left -= amount;
    return true;
  }
}

/** 소켓 하나가 보내는 메시지를 센다. 토큰을 확인하기 전부터 본다. */
export class SocketGuard {
  private readonly messages: RateBucket;
  private readonly bytes: RateBucket;
  private readonly tokens: RateBucket;
  private readonly reads: RateBucket;

  constructor(
    private readonly limits: RealtimeLimits,
    now?: () => number,
  ) {
    this.messages = new RateBucket(limits.messages, now);
    this.bytes = new RateBucket(limits.bytes, now);
    this.tokens = new RateBucket(limits.tokens, now);
    this.reads = new RateBucket(limits.reads, now);
  }

  /** 받아도 되면 null, 상한을 넘었으면 그 이유다. 이유에는 보낸 내용을 담지 않는다. */
  check(data: Uint8Array): string | null {
    if (!this.messages.spend(1)) {
      return "too-many-messages";
    }
    if (!this.bytes.spend(data.byteLength)) {
      return "too-many-bytes";
    }
    let addressBytes: number;
    let type: number;
    let asksForAll: boolean;
    try {
      const decoder = decoding.createDecoder(data);
      addressBytes = decoding.readVarUint(decoder);
      if (addressBytes > MAX_ADDRESS_BYTES) {
        return "address-too-long";
      }
      decoding.readUint8Array(decoder, addressBytes);
      type = decoding.readVarUint(decoder);
      asksForAll =
        type === QUERY_AWARENESS_MESSAGE ||
        ((type === SYNC_MESSAGE || type === SYNC_REPLY_MESSAGE) &&
          decoding.readVarUint(decoder) === SYNC_STEP_1);
    } catch {
      return "malformed-message";
    }
    if (
      type === AWARENESS_MESSAGE &&
      data.byteLength > this.limits.maxAwarenessBytes
    ) {
      return "awareness-too-large";
    }
    if (type === AUTH_MESSAGE && !this.tokens.spend(1)) {
      return "too-many-tokens";
    }
    if (asksForAll && !this.reads.spend(1)) {
      return "too-many-reads";
    }
    return null;
  }
}

/** 업그레이드 요청에 붙이는 번호. 연결이 생긴 뒤 어느 소켓이었는지 이것으로 찾는다. 보낸 값은 덮어쓴다. */
const SOCKET_ID_HEADER = "x-tripcanvas-socket";

/** 막힌 소켓을 찾는 간격(ms). */
const SWEEP_INTERVAL_MS = 1_000;

/**
 * 열린 TCP 소켓. 다 오지 않은 메시지와 다 보내지 못한 답은 WebSocket 쪽에서 보이지 않아 여기서 잰다.
 */
export class OpenSockets {
  private readonly sockets = new Map<string, Socket>();
  private readonly loggedIn = new Set<string>();
  private readonly sweeper: NodeJS.Timeout;

  constructor(
    private readonly limits: RealtimeLimits,
    private readonly warn: (message: string) => void,
  ) {
    // 남이 고친 것을 받기만 하고 읽지 않는 소켓은 메시지를 보내지 않으니 때마다 본다.
    this.sweeper = setInterval(() => {
      for (const id of this.sockets.keys()) {
        this.dropIfStuck(id);
      }
    }, SWEEP_INTERVAL_MS);
    this.sweeper.unref();
  }

  get size(): number {
    return this.sockets.size;
  }

  /** 업그레이드를 받아들인 소켓을 센다. 닫히면 저절로 뺀다. */
  add(request: IncomingMessage, socket: Socket): void {
    const id = randomUUID();
    request.headers[SOCKET_ID_HEADER] = id;
    this.sockets.set(id, socket);
    socket.once("close", () => {
      this.sockets.delete(id);
      this.loggedIn.delete(id);
    });
  }

  /** 로그인할 때까지 받은 양을 잰다. 메시지가 다 오기 전에 끊는다. WebSocket이 열린 뒤에 부른다. */
  watchLogin(headers: Headers): void {
    const id = headers.get(SOCKET_ID_HEADER) ?? "";
    const socket = this.sockets.get(id);
    if (socket === undefined) {
      return;
    }
    const check = () => {
      if (this.loggedIn.has(id)) {
        socket.off("data", check);
      } else if (socket.bytesRead > this.limits.maxBytesBeforeLogin) {
        this.drop(socket, "too-many-bytes-before-login");
      }
    };
    socket.on("data", check);
  }

  /** 이 소켓이 맞는 토큰을 하나라도 보냈다. */
  markLoggedIn(headers: Headers): void {
    const id = headers.get(SOCKET_ID_HEADER) ?? "";
    if (this.sockets.has(id)) {
      this.loggedIn.add(id);
    }
  }

  /** 보낼 것이 너무 쌓였으면 끊는다. 답을 하나 만들기 전마다 부른다. 끊었으면 true다. */
  dropIfStuckFor(headers: Headers): boolean {
    return this.dropIfStuck(headers.get(SOCKET_ID_HEADER) ?? "");
  }

  stop(): void {
    clearInterval(this.sweeper);
  }

  private dropIfStuck(id: string): boolean {
    const socket = this.sockets.get(id);
    if (
      socket === undefined ||
      socket.destroyed ||
      socket.writableLength <= this.limits.maxBufferedBytes
    ) {
      return false;
    }
    this.drop(socket, "too-much-unread");
    return true;
  }

  private drop(socket: Socket, reason: string): void {
    if (!socket.destroyed) {
      this.warn(`상한을 넘어 소켓을 끊었다: ${reason}`);
      socket.destroy();
    }
  }
}

/** 닫을 수 있는 소켓. `terminate`는 ws에만 있다. */
interface ClosableSocket {
  close(code?: number, reason?: string): void;
  terminate?(): void;
}

function closeSocket(socket: ClosableSocket, reason: string): void {
  socket.close(LIMIT_CLOSE_CODE, reason);
  setTimeout(() => {
    socket.terminate?.();
  }, TERMINATE_AFTER_MS).unref();
}

/** 새로 열리는 소켓마다 `SocketGuard`를 붙인다. 넘으면 그 소켓을 닫고 뒤에 온 메시지는 버린다. */
export function guardSockets<Context>(
  instance: Hocuspocus<Context>,
  limits: RealtimeLimits,
  sockets: OpenSockets,
  warn: (message: string) => void,
): void {
  const accept = instance.handleConnection.bind(instance);
  instance.handleConnection = (socket, request, context) => {
    const client = accept(socket, request, context);
    sockets.watchLogin(request.headers);
    const handle = client.handleMessage;
    const guard = new SocketGuard(limits);
    let closed = false;
    client.handleMessage = (data) => {
      if (closed) {
        return;
      }
      const reason = guard.check(data);
      if (reason === null) {
        handle(data);
        return;
      }
      closed = true;
      warn(`상한을 넘어 소켓을 닫았다: ${reason}`);
      closeSocket(socket, reason);
    };
    return client;
  };
}

/** 소켓마다 열린 문서를 센다. */
export class DocumentCounter {
  private readonly open = new Map<string, number>();

  constructor(private readonly max: number) {}

  /** 붙은 연결을 센다. 상한을 넘으면 소켓을 닫고 false다. 연결이 닫히면 저절로 뺀다. */
  add(connection: Connection): boolean {
    const { socketId } = connection;
    // 붙는 사이 이미 닫힌 연결은 닫힘 알림이 다시 오지 않는다.
    if (!connection.document.hasConnection(connection)) {
      return true;
    }
    const count = (this.open.get(socketId) ?? 0) + 1;
    this.open.set(socketId, count);
    connection.onClose(() => {
      const left = (this.open.get(socketId) ?? 1) - 1;
      if (left > 0) {
        this.open.set(socketId, left);
      } else {
        this.open.delete(socketId);
      }
    });
    if (count <= this.max) {
      return true;
    }
    closeSocket(connection.webSocket, "too-many-documents");
    return false;
  }
}

/**
 * 연결 하나가 접속 상태를 `max`개까지만 띄우게 한다. 넘는 상태는 `states`에서 빼서 퍼지지 않게 한다.
 * 이미 띄운 상태를 바꾸는 것은 막지 않는다.
 */
export function dropExtraStates(
  owned: ReadonlySet<number>,
  states: Map<number, unknown>,
  max: number,
): void {
  let count = owned.size;
  for (const clientId of states.keys()) {
    if (owned.has(clientId)) {
      continue;
    }
    if (count >= max) {
      states.delete(clientId);
    } else {
      count += 1;
    }
  }
}

/**
 * 브라우저가 보낸 `Origin`이 이 주소의 화면인가. 화면과 실시간 서버는 한 주소 아래 있다(결정 0014).
 * 브라우저가 아니면 `Origin`이 없다. 그런 쪽은 토큰으로만 막는다.
 */
export function isSameOrigin(
  origin: string | undefined,
  host: string | undefined,
): boolean {
  if (origin === undefined) {
    return true;
  }
  try {
    return new URL(origin).host === host?.toLowerCase();
  } catch {
    return false;
  }
}

/** 로그에 남길 문서 이름. 로그인 전에 받은 값이라 줄바꿈으로 로그를 꾸미거나 길게 늘이지 못하게 한다. */
export function safeName(documentName: string): string {
  const printable = documentName.replace(/[^\x20-\x7e]/g, "?");
  return printable.length > 100 ? `${printable.slice(0, 100)}…` : printable;
}
