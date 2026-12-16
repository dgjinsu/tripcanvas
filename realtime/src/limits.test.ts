import * as encoding from "lib0/encoding";
import type { IncomingMessage } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  DEFAULT_LIMITS,
  dropExtraStates,
  isSameOrigin,
  MAX_ADDRESS_BYTES,
  OpenSockets,
  RateBucket,
  safeName,
  SocketGuard,
} from "./limits.js";

const SYNC = 0;
const AWARENESS = 1;
const AUTH = 2;

/** 주소와 종류 뒤에 1을 `bytes`만큼 붙인 메시지. 동기화 메시지면 변경(1)이 된다. */
function message(type: number, bytes = 1, address = "trip:1"): Uint8Array {
  const encoder = encoding.createEncoder();
  encoding.writeVarString(encoder, address);
  encoding.writeVarUint(encoder, type);
  encoding.writeUint8Array(encoder, new Uint8Array(bytes).fill(1));
  return encoding.toUint8Array(encoder);
}

/** 손으로 돌리는 시계. */
function clock() {
  let ms = 0;
  return {
    now: () => ms,
    advance: (by: number) => {
      ms += by;
    },
  };
}

describe("RateBucket", () => {
  it("한꺼번에 burst까지 쓰고, 쓴 만큼 시간이 지나면 다시 찬다", () => {
    const time = clock();
    const bucket = new RateBucket({ burst: 3, perSecond: 2 }, time.now);

    expect([1, 1, 1, 1].map((n) => bucket.spend(n))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    time.advance(500);
    expect(bucket.spend(1)).toBe(true);
    expect(bucket.spend(1)).toBe(false);
  });

  it("오래 쉬어도 burst보다 많이 쌓이지 않는다", () => {
    const time = clock();
    const bucket = new RateBucket({ burst: 3, perSecond: 2 }, time.now);

    time.advance(60_000);

    expect(bucket.spend(4)).toBe(false);
    expect(bucket.spend(3)).toBe(true);
  });
});

describe("DEFAULT_LIMITS", () => {
  it("받아도 되는 가장 큰 메시지가 바이트 수 상한에 걸리지 않는다", () => {
    expect(DEFAULT_LIMITS.bytes.burst).toBeGreaterThan(
      DEFAULT_LIMITS.maxMessageBytes,
    );
  });
});

describe("SocketGuard", () => {
  it("한 시간 동안 초당 25번 보내는 화면은 막지 않는다", () => {
    const time = clock();
    const guard = new SocketGuard(DEFAULT_LIMITS, time.now);
    const cursor = message(AWARENESS, 1_000);

    for (let i = 0; i < 25 * 3_600; i += 1) {
      expect(guard.check(cursor)).toBeNull();
      time.advance(40);
    }
  });

  it("메시지 수와 바이트 수를 따로 센다", () => {
    const time = clock();
    const many = new SocketGuard(
      { ...DEFAULT_LIMITS, messages: { burst: 2, perSecond: 1 } },
      time.now,
    );
    expect(many.check(message(SYNC))).toBeNull();
    expect(many.check(message(SYNC))).toBeNull();
    expect(many.check(message(SYNC))).toBe("too-many-messages");

    const heavy = new SocketGuard(
      { ...DEFAULT_LIMITS, bytes: { burst: 1_000, perSecond: 1 } },
      time.now,
    );
    expect(heavy.check(message(SYNC, 900))).toBeNull();
    expect(heavy.check(message(SYNC, 900))).toBe("too-many-bytes");
  });

  it("접속 상태는 크기를 따로 보고, 문서 변경은 그보다 커도 된다", () => {
    const guard = new SocketGuard(DEFAULT_LIMITS);

    expect(guard.check(message(SYNC, DEFAULT_LIMITS.maxAwarenessBytes))).toBe(
      null,
    );
    expect(
      guard.check(message(AWARENESS, DEFAULT_LIMITS.maxAwarenessBytes)),
    ).toBe("awareness-too-large");
  });

  it("문서 전체를 달라는 요청만 따로 센다. 변경은 세지 않는다", () => {
    const time = clock();
    const guard = new SocketGuard(
      { ...DEFAULT_LIMITS, reads: { burst: 1, perSecond: 1 } },
      time.now,
    );
    const step = (type: number, kind: number) => {
      const encoder = encoding.createEncoder();
      encoding.writeVarString(encoder, "trip:1");
      encoding.writeVarUint(encoder, type);
      encoding.writeVarUint(encoder, kind);
      return encoding.toUint8Array(encoder);
    };

    expect(guard.check(step(SYNC, 0))).toBeNull();
    expect(guard.check(step(SYNC, 2))).toBeNull();
    expect(guard.check(step(SYNC, 1))).toBeNull();
    expect(guard.check(step(4, 0))).toBe("too-many-reads");
  });

  it("토큰 수는 다른 메시지와 따로 센다", () => {
    const time = clock();
    const guard = new SocketGuard(
      { ...DEFAULT_LIMITS, tokens: { burst: 1, perSecond: 1 } },
      time.now,
    );

    expect(guard.check(message(AUTH))).toBeNull();
    expect(guard.check(message(SYNC))).toBeNull();
    expect(guard.check(message(AUTH))).toBe("too-many-tokens");
  });

  it("화면이 쓰는 가장 긴 주소는 받는다", () => {
    const uuid = "00000000-0000-4000-8000-000000000000";
    const guard = new SocketGuard(DEFAULT_LIMITS);

    expect(
      guard.check(message(SYNC, 1, `page:${uuid}:${uuid}\0${uuid}`)),
    ).toBeNull();
    expect(
      guard.check(message(SYNC, 1, "x".repeat(MAX_ADDRESS_BYTES + 1))),
    ).toBe("address-too-long");
  });

  it.each([
    { case: "빈 메시지", data: [] },
    { case: "길이만 있는 메시지", data: [200] },
    { case: "주소가 잘린 메시지", data: [10, 1, 2] },
    { case: "종류가 없는 메시지", data: [1, 65] },
  ])("읽을 수 없으면 던지지 않고 이유를 준다: $case", ({ data }) => {
    expect(new SocketGuard(DEFAULT_LIMITS).check(new Uint8Array(data))).toBe(
      "malformed-message",
    );
  });
});

describe("OpenSockets", () => {
  /** 쌓인 양을 손으로 정하는 소켓 */
  function open(sockets: OpenSockets) {
    const socket = new Socket();
    let buffered = 0;
    Object.defineProperty(socket, "writableLength", { get: () => buffered });
    sockets.add({ headers: {} } as IncomingMessage, socket);
    return {
      socket,
      buffer: (bytes: number) => {
        buffered = bytes;
      },
    };
  }

  function start() {
    const sockets = new OpenSockets(
      {
        ...DEFAULT_LIMITS,
        maxBufferedBytes: 100,
        stuckAfterMs: 1_000,
        maxTotalBufferedBytes: 1_000,
      },
      () => undefined,
    );
    onTestFinished(() => {
      sockets.stop();
    });
    return sockets;
  }

  it("쌓인 것이 오래 줄지 않을 때만 끊는다. 한 번 줄면 처음부터 센다", () => {
    const sockets = start();
    const { socket, buffer } = open(sockets);

    buffer(101);
    sockets.sweep(0);
    sockets.sweep(999);
    expect(socket.destroyed).toBe(false);
    buffer(100);
    sockets.sweep(1_000);
    buffer(101);
    sockets.sweep(1_001);
    sockets.sweep(2_000);
    expect(socket.destroyed).toBe(false);
    sockets.sweep(2_001);
    expect(socket.destroyed).toBe(true);
  });

  it("합이 크면 많이 쌓인 소켓부터, 합이 상한 아래가 될 때까지만 끊는다", () => {
    const sockets = start();
    const small = open(sockets);
    const large = open(sockets);
    const middle = open(sockets);
    small.buffer(300);
    large.buffer(700);
    middle.buffer(600);

    sockets.sweep(0);

    expect(large.socket.destroyed).toBe(true);
    expect(middle.socket.destroyed).toBe(false);
    expect(small.socket.destroyed).toBe(false);
  });

  it("닫힌 소켓은 세지 않는다", async () => {
    const sockets = start();
    const { socket } = open(sockets);
    expect(sockets.size).toBe(1);

    const closed = new Promise((resolve) => socket.once("close", resolve));
    socket.destroy();
    await closed;

    expect(sockets.size).toBe(0);
  });
});

describe("dropExtraStates", () => {
  it("앞서 띄운 것까지 세고, 이미 띄운 것은 남긴다", () => {
    const states = new Map([1, 2, 3, 4].map((id) => [id, {}]));

    dropExtraStates(new Set([3, 9]), states, 3);

    expect([...states.keys()]).toEqual([1, 3]);
  });
});

describe("isSameOrigin", () => {
  it.each([
    { origin: undefined, host: "trip.example.com", same: true },
    {
      origin: "https://trip.example.com",
      host: "trip.example.com",
      same: true,
    },
    {
      origin: "https://trip.example.com",
      host: "Trip.Example.com",
      same: true,
    },
    { origin: "http://localhost:5173", host: "localhost:5173", same: true },
    { origin: "http://localhost:5173", host: "localhost:1234", same: false },
    { origin: "https://evil.example", host: "trip.example.com", same: false },
    { origin: "null", host: "trip.example.com", same: false },
    { origin: "", host: "trip.example.com", same: false },
    { origin: "https://trip.example.com", host: undefined, same: false },
  ])("$origin → $host: $same", ({ origin, host, same }) => {
    expect(isSameOrigin(origin, host)).toBe(same);
  });
});

describe("safeName", () => {
  it("문서 이름은 그대로 두고, 제어 문자는 바꾸고, 길면 자른다", () => {
    expect(safeName("trip:00000000-0000-4000-8000-000000000000")).toBe(
      "trip:00000000-0000-4000-8000-000000000000",
    );
    expect(safeName("a\r\n\u001b[31m\u2028b")).toBe("a???[31m?b");
    expect(safeName("x".repeat(500))).toHaveLength(101);
  });
});
