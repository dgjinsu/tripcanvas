import type { Connection, Hocuspocus } from "@hocuspocus/server";
import * as decoding from "lib0/decoding";

/**
 * 한 사람이 서버를 멈추지 못하게 두는 상한(결정 0051).
 * 핀 300개와 10명이 쓰는 양보다 훨씬 넉넉하다. 넘는 것은 고장 난 화면이나 일부러 보내는 것뿐이다.
 */
export interface RealtimeLimits {
  /** 서버가 한꺼번에 여는 소켓 수. 넘으면 업그레이드를 503으로 거절한다. */
  maxSockets: number;
  /** 메시지 하나의 크기(바이트). 넘으면 소켓을 닫는다. 로그인 전에도 본다. */
  maxMessageBytes: number;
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
}

/** `burst`까지 한꺼번에 쓰고, 쓴 만큼 1초에 `perSecond`씩 다시 찬다. */
export interface RateLimit {
  burst: number;
  perSecond: number;
}

const MIB = 1024 * 1024;

export const DEFAULT_LIMITS: RealtimeLimits = {
  maxSockets: 1_000,
  // Hocuspocus가 문서를 여는 동안 쌓아 두는 양(maxUnauthenticatedQueueSize)과 같다.
  maxMessageBytes: 5 * MIB,
  authenticationTimeoutMs: 20_000,
  maxDocumentsPerSocket: 20,
  maxAwarenessBytes: 16 * 1024,
  maxAwarenessStates: 10,
  messages: { burst: 1_000, perSecond: 200 },
  bytes: { burst: 20 * MIB, perSecond: MIB },
  tokens: { burst: 60, perSecond: 1 },
};

/** 상한을 넘어 소켓을 닫을 때 보내는 코드. 화면은 끊김으로 보고 잠시 뒤 다시 연결한다. */
export const LIMIT_CLOSE_CODE = 4429;

/**
 * 메시지의 주소(`{문서 이름}\0{세션 id}`)의 길이. 화면이 쓰는 가장 긴 주소는 100바이트쯤이다.
 * 서버가 보내는 모든 메시지에 이 주소가 붙고, 거절하면 로그에 남아서 길게 받지 않는다.
 */
export const MAX_ADDRESS_BYTES = 256;

// Hocuspocus의 메시지 종류(MessageType). 패키지가 값을 내보내지 않는다.
const AWARENESS_MESSAGE = 1;
const AUTH_MESSAGE = 2;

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

  constructor(
    private readonly limits: RealtimeLimits,
    now?: () => number,
  ) {
    this.messages = new RateBucket(limits.messages, now);
    this.bytes = new RateBucket(limits.bytes, now);
    this.tokens = new RateBucket(limits.tokens, now);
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
    try {
      const decoder = decoding.createDecoder(data);
      addressBytes = decoding.readVarUint(decoder);
      if (addressBytes > MAX_ADDRESS_BYTES) {
        return "address-too-long";
      }
      decoding.readUint8Array(decoder, addressBytes);
      type = decoding.readVarUint(decoder);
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
    return null;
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
  warn: (message: string) => void,
): void {
  const accept = instance.handleConnection.bind(instance);
  instance.handleConnection = (socket, request, context) => {
    const client = accept(socket, request, context);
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
