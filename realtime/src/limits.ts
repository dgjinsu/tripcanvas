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
  /**
   * 소켓 하나에 보내려고 쌓아 둔 바이트 수. 넘은 채로 또 통째로 달라고 하거나 `stuckAfterMs` 동안 줄지 않으면 끊는다.
   * 넘었다고 바로 끊지 않는다. 큰 문서를 느리게 받는 화면은 다시 연결해도 또 끊겨서 영영 열지 못한다.
   */
  maxBufferedBytes: number;
  /** 쌓인 것이 이만큼 이어서 `maxBufferedBytes`를 넘으면 받지 않는 상대로 본다(ms). */
  stuckAfterMs: number;
  /** 모든 소켓에 쌓아 둔 바이트 수의 합. 넘으면 가장 많이 쌓인 소켓부터 끊는다. */
  maxTotalBufferedBytes: number;
  /** 모든 소켓에서 다 오지 않은 메시지의 바이트 수의 합. 넘으면 가장 많이 보낸 소켓부터 끊는다. */
  maxTotalIncomingBytes: number;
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
  // 운영 컨테이너의 메모리는 384MB다(infra/compose.prod.yml).
  maxBufferedBytes: 8 * MIB,
  stuckAfterMs: 60_000,
  maxTotalBufferedBytes: 128 * MIB,
  maxTotalIncomingBytes: 64 * MIB,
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

interface MessageHead {
  addressBytes: number;
  type: number;
  /** 문서나 접속 상태를 통째로 달라는 요청인가. 작은 요청에 큰 답이 나간다. */
  asksForAll: boolean;
}

/** 주소와 종류만 읽는다. 문서 내용은 보지 않는다. 읽을 수 없으면 던진다. */
function readHead(data: Uint8Array): MessageHead {
  const decoder = decoding.createDecoder(data);
  const addressBytes = decoding.readVarUint(decoder);
  decoding.readUint8Array(decoder, addressBytes);
  const type = decoding.readVarUint(decoder);
  const asksForAll =
    type === QUERY_AWARENESS_MESSAGE ||
    ((type === SYNC_MESSAGE || type === SYNC_REPLY_MESSAGE) &&
      decoding.readVarUint(decoder) === SYNC_STEP_1);
  return { addressBytes, type, asksForAll };
}

/** `SocketGuard`를 지난 메시지가 문서나 접속 상태를 통째로 달라는 요청인가. */
export function asksForAll(data: Uint8Array): boolean {
  return readHead(data).asksForAll;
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
    let head: MessageHead;
    try {
      head = readHead(data);
    } catch {
      return "malformed-message";
    }
    const { type, asksForAll } = head;
    if (head.addressBytes > MAX_ADDRESS_BYTES) {
      return "address-too-long";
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

interface OpenSocket {
  readonly socket: Socket;
  loggedIn: boolean;
  /** 마지막으로 메시지를 다 받았을 때의 `bytesRead` */
  readUntil: number;
  /** 다 오지 않은 메시지의 바이트 수 */
  incoming: number;
  /** 쌓인 것이 상한을 넘기 시작한 때. 넘지 않았으면 null이다. */
  overSince: number | null;
}

/**
 * 열린 TCP 소켓. 다 오지 않은 메시지와 다 보내지 못한 답은 WebSocket 쪽에서 보이지 않아 여기서 잰다.
 */
export class OpenSockets {
  private readonly sockets = new Map<string, OpenSocket>();
  private readonly sweeper: NodeJS.Timeout;
  private totalIncoming = 0;

  constructor(
    private readonly limits: RealtimeLimits,
    private readonly warn: (message: string) => void,
  ) {
    this.sweeper = setInterval(() => {
      this.sweep(performance.now());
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
    const entry: OpenSocket = {
      socket,
      loggedIn: false,
      readUntil: 0,
      incoming: 0,
      overSince: null,
    };
    this.sockets.set(id, entry);
    socket.once("close", () => {
      this.setIncoming(entry, 0);
      this.sockets.delete(id);
    });
  }

  /** 받는 양을 재기 시작한다. 메시지가 다 오기 전에도 끊을 수 있다. WebSocket이 열린 뒤에 부른다. */
  watchIncoming(headers: Headers): void {
    const entry = this.find(headers);
    if (entry === undefined) {
      return;
    }
    const { socket } = entry;
    entry.readUntil = socket.bytesRead;
    // WebSocket이 먼저 붙인 처리기가 메시지를 꺼낸 뒤에 불린다.
    socket.on("data", () => {
      if (
        !entry.loggedIn &&
        socket.bytesRead > this.limits.maxBytesBeforeLogin
      ) {
        this.drop(entry, "too-many-bytes-before-login");
        return;
      }
      this.setIncoming(entry, socket.bytesRead - entry.readUntil);
      // 데이터가 올 때마다 모든 소켓을 훑지 않게 더해 둔 값으로 먼저 본다.
      if (this.totalIncoming > this.limits.maxTotalIncomingBytes) {
        this.dropLargest(
          this.limits.maxTotalIncomingBytes,
          (open) => open.incoming,
          "too-many-bytes-arriving",
        );
      }
    });
  }

  /** 이 소켓에서 메시지 하나가 다 왔다. */
  messageArrived(headers: Headers): void {
    const entry = this.find(headers);
    if (entry !== undefined) {
      entry.readUntil = entry.socket.bytesRead;
      this.setIncoming(entry, 0);
    }
  }

  /** 이 소켓이 맞는 토큰을 하나라도 보냈다. */
  markLoggedIn(headers: Headers): void {
    const entry = this.find(headers);
    if (entry !== undefined) {
      entry.loggedIn = true;
    }
  }

  /**
   * 문서나 접속 상태를 통째로 보내도 되는가. 앞서 보낸 것도 다 받지 않고 또 달라고 하면 끊고 false다.
   * 답을 만들기 직전에 부른다. 줄 선 요청은 한꺼번에 처리되어 `sweep`이 끼어들지 못한다.
   */
  canSendAll(headers: Headers): boolean {
    const entry = this.find(headers);
    if (entry === undefined || entry.socket.destroyed) {
      return false;
    }
    if (entry.socket.writableLength > this.limits.maxBufferedBytes) {
      this.drop(entry, "too-much-unread");
      return false;
    }
    this.dropMostBuffered();
    return !entry.socket.destroyed;
  }

  /** 남이 고친 것을 받기만 하고 읽지 않는 소켓은 아무것도 달라고 하지 않으니 때마다 본다. */
  sweep(now: number): void {
    for (const entry of this.sockets.values()) {
      if (entry.socket.writableLength <= this.limits.maxBufferedBytes) {
        entry.overSince = null;
        continue;
      }
      entry.overSince ??= now;
      if (now - entry.overSince >= this.limits.stuckAfterMs) {
        this.drop(entry, "too-much-unread");
      }
    }
    this.dropMostBuffered();
  }

  stop(): void {
    clearInterval(this.sweeper);
  }

  private find(headers: Headers): OpenSocket | undefined {
    return this.sockets.get(headers.get(SOCKET_ID_HEADER) ?? "");
  }

  private setIncoming(entry: OpenSocket, bytes: number): void {
    this.totalIncoming += bytes - entry.incoming;
    entry.incoming = bytes;
  }

  private dropMostBuffered(): void {
    this.dropLargest(
      this.limits.maxTotalBufferedBytes,
      (open) => open.socket.writableLength,
      "too-much-unread-in-total",
    );
  }

  /** 열린 소켓의 합이 `max` 아래가 될 때까지 가장 큰 것부터 끊는다. */
  private dropLargest(
    max: number,
    bytesOf: (open: OpenSocket) => number,
    reason: string,
  ): void {
    const open = [...this.sockets.values()].filter(
      ({ socket }) => !socket.destroyed,
    );
    let total = open.reduce((sum, entry) => sum + bytesOf(entry), 0);
    if (total <= max) {
      return;
    }
    open.sort((a, b) => bytesOf(b) - bytesOf(a));
    for (const entry of open) {
      if (total <= max) {
        return;
      }
      total -= bytesOf(entry);
      this.drop(entry, reason);
    }
  }

  private drop({ socket }: OpenSocket, reason: string): void {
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
    sockets.watchIncoming(request.headers);
    const handle = client.handleMessage;
    const guard = new SocketGuard(limits);
    let closed = false;
    client.handleMessage = (data) => {
      sockets.messageArrived(request.headers);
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
