import { WebSocketStatus } from "@hocuspocus/provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  connectPage,
  connectTrip,
  LOCAL_WAIT_MS,
  retryDelay,
  type ConnectionState,
  type ProviderOptions,
} from "./tripConnection";

// 실시간 서버 없이 공급자를 바꿔 끼워 연결 상태와 다시 시도를 본다.

function setup({ persistLocally = true } = {}) {
  let options: ProviderOptions | undefined;
  const provider = {
    isSynced: false,
    authenticate: vi.fn(() => Promise.resolve()),
    connect: vi.fn(() => Promise.resolve()),
    destroy: vi.fn(),
  };
  const local = {
    whenSynced: Promise.resolve(),
    destroy: vi.fn(() => Promise.resolve()),
  };
  const createLocalStore = vi.fn(() => local);
  const connection = connectTrip({
    tripId: "t-1",
    token: "jwt",
    url: "ws://localhost:5173/realtime",
    persistLocally,
    createProvider: (o) => {
      options = o;
      return provider;
    },
    createLocalStore,
  });
  const states: ConnectionState[] = [];
  connection.subscribe((s) => states.push(s));
  if (options === undefined) {
    throw new Error("공급자를 만들지 않았다");
  }
  return {
    connection,
    provider,
    local,
    createLocalStore,
    events: options,
    status: () => connection.getState().status,
    states,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("connectTrip", () => {
  it("문서 이름 trip:{여행 id}와 토큰으로 연결한다", () => {
    const { events, createLocalStore } = setup();
    expect(events).toMatchObject({
      name: "trip:t-1",
      token: "jwt",
      url: "ws://localhost:5173/realtime",
    });
    expect(createLocalStore).toHaveBeenCalledWith(
      "tripcanvas.trip:t-1",
      expect.anything(),
    );
  });

  it("연결하고 문서를 맞추면 synced다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    expect(t.status()).toBe("connected");
    t.events.onSynced({ state: true });
    expect(t.status()).toBe("synced");
  });

  it("보기 권한으로 받으면 readOnly다", () => {
    const t = setup();
    t.events.onAuthenticated({ scope: "readonly" });
    expect(t.connection.getState().readOnly).toBe(true);
  });

  it("보기 연결은 이 기기에 저장하지 않는다", () => {
    const t = setup({ persistLocally: false });
    expect(t.createLocalStore).not.toHaveBeenCalled();
  });

  it("기기 저장본을 불러오면 알린다", async () => {
    const t = setup();
    await vi.waitFor(() =>
      expect(t.connection.getState().localLoaded).toBe(true),
    );
  });

  it("waitForLocal이면 기기 저장본을 다 읽은 뒤에 서버에 연결한다", async () => {
    let loaded!: () => void;
    const createProvider = vi.fn(() => ({
      isSynced: false,
      authenticate: () => Promise.resolve(),
      connect: () => Promise.resolve(),
      destroy: vi.fn(),
    }));
    const options = {
      tripId: "t-1",
      token: "jwt",
      url: "ws://localhost/realtime",
      persistLocally: true,
      waitForLocal: true,
      createProvider,
      createLocalStore: () => ({
        whenSynced: new Promise<void>((resolve) => (loaded = resolve)),
        destroy: () => Promise.resolve(),
      }),
    };
    const first = connectTrip(options);
    expect(createProvider).not.toHaveBeenCalled();
    expect(first.awareness).toBeNull();
    first.reconnect();
    loaded();
    await vi.advanceTimersByTimeAsync(0);
    expect(createProvider).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(LOCAL_WAIT_MS);
    expect(createProvider).toHaveBeenCalledTimes(1);

    // IndexedDB가 답하지 않으면 정한 시간만 기다린다.
    const second = connectTrip(options);
    await vi.advanceTimersByTimeAsync(LOCAL_WAIT_MS - 1);
    expect(createProvider).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(createProvider).toHaveBeenCalledTimes(2);

    // 기다리는 사이 닫으면 연결하지 않는다.
    const third = connectTrip(options);
    third.destroy();
    loaded();
    await vi.advanceTimersByTimeAsync(LOCAL_WAIT_MS);
    expect(createProvider).toHaveBeenCalledTimes(2);
    first.destroy();
    second.destroy();
  });

  it("서버가 받지 않은 내 변경이 있는지 알린다", () => {
    const t = setup();
    const seen: boolean[] = [];
    const off = t.connection.subscribeUnsent(() =>
      seen.push(t.connection.hasUnsent()),
    );
    // 맞추기 전에는 기기에만 남은 변경이 있을 수 있다.
    expect(t.connection.hasUnsent()).toBe(true);
    t.events.onUnsyncedChanges({ number: 1 });
    t.events.onUnsyncedChanges({ number: 0 });
    t.events.onUnsyncedChanges({ number: 1 });
    t.events.onUnsyncedChanges({ number: 2 });
    t.events.onUnsyncedChanges({ number: 1 });
    t.events.onUnsyncedChanges({ number: 0 });
    expect(seen).toEqual([false, true, false]);
    off();
    t.events.onUnsyncedChanges({ number: 1 });
    expect(seen).toHaveLength(3);
    expect(t.connection.hasUnsent()).toBe(true);
  });

  it("서버가 보낸 메시지 가운데 아는 것만 알리고, 닫은 뒤에는 알리지 않는다 (결정 0091)", () => {
    const t = setup();
    const seen: string[] = [];
    t.connection.subscribeNotices((notice) => seen.push(notice));
    t.events.onStateless({ payload: '{"type":"participants"}' });
    t.events.onStateless({ payload: '{"type":"later"}' });
    t.events.onStateless({ payload: "not json" });
    expect(seen).toEqual(["participants"]);
    t.connection.destroy();
    t.events.onStateless({ payload: '{"type":"participants"}' });
    expect(seen).toEqual(["participants"]);
  });

  it("permission-denied만 토큰 거절로 보고 다시 시도하지 않는다", () => {
    const t = setup();
    t.events.onAuthenticationFailed({ reason: "permission-denied" });
    expect(t.status()).toBe("rejected");
    vi.advanceTimersByTime(60_000);
    expect(t.provider.authenticate).not.toHaveBeenCalled();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    expect(t.status()).toBe("rejected");
  });

  it("문서를 열지 못한 실패는 토큰을 그대로 두고 점점 늦게 다시 시도한다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    expect(t.status()).toBe("unavailable");

    vi.advanceTimersByTime(999);
    expect(t.provider.authenticate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);

    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    vi.advanceTimersByTime(1_999);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(2);

    t.events.onAuthenticated({ scope: "read-write" });
    expect(t.status()).toBe("connected");
    t.events.onSynced({ state: true });
    expect(t.status()).toBe("synced");
    expect(t.states.some((s) => s.status === "rejected")).toBe(false);
  });

  it("다시 들어간 문서가 이미 맞춰져 있으면 바로 synced다", () => {
    const t = setup();
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    t.provider.isSynced = true;
    t.events.onAuthenticated({ scope: "read-write" });
    expect(t.status()).toBe("synced");
  });

  it("서버가 문서 연결만 닫으면 끊김으로 보이고 열린 소켓으로 다시 연다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onSynced({ state: true });
    t.events.onClose();
    expect(t.status()).toBe("disconnected");
    vi.advanceTimersByTime(1_000);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);
  });

  it("그 사이 소켓이 다시 연결되면 예약한 재시도를 건너뛴다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onClose();
    t.events.onStatus({ status: WebSocketStatus.Disconnected });
    t.events.onStatus({ status: WebSocketStatus.Connected });
    vi.advanceTimersByTime(60_000);
    expect(t.provider.authenticate).not.toHaveBeenCalled();
  });

  it("맞추면 재시도 간격을 처음부터 센다", () => {
    const t = setup();
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    vi.advanceTimersByTime(1_000);
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    vi.advanceTimersByTime(2_000);
    t.events.onSynced({ state: true });
    t.events.onClose();
    vi.advanceTimersByTime(1_000);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(3);
  });

  it("끊긴 뒤 다시 잇는 시도 중에는 끊김으로 둔다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connecting });
    expect(t.status()).toBe("connecting");
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onStatus({ status: WebSocketStatus.Disconnected });
    t.events.onStatus({ status: WebSocketStatus.Connecting });
    expect(t.status()).toBe("disconnected");
    t.events.onStatus({ status: WebSocketStatus.Connected });
    expect(t.status()).toBe("connected");
  });

  it("지금 연결은 예약한 재시도를 당기고 끊긴 소켓을 바로 연다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onClose();
    t.connection.reconnect();
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);
    expect(t.provider.connect).toHaveBeenCalledTimes(1);
    // 당긴 재시도는 다시 돌지 않는다.
    vi.advanceTimersByTime(60_000);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);
  });

  it("문서를 못 연 상태에서 지금 연결을 누르고 또 실패하면 재시도를 한 번만 예약한다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Connected });
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    t.connection.reconnect();
    expect(t.provider.authenticate).toHaveBeenCalledTimes(1);
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    vi.advanceTimersByTime(60_000);
    expect(t.provider.authenticate).toHaveBeenCalledTimes(2);
  });

  it("예약한 재시도가 없으면 소켓만 다시 연다", () => {
    const t = setup();
    t.events.onStatus({ status: WebSocketStatus.Disconnected });
    t.connection.reconnect();
    expect(t.provider.authenticate).not.toHaveBeenCalled();
    expect(t.provider.connect).toHaveBeenCalledTimes(1);
  });

  it("토큰이 거절됐거나 닫은 뒤에는 지금 연결이 아무것도 안 한다", () => {
    const rejected = setup();
    rejected.events.onAuthenticationFailed({ reason: "permission-denied" });
    rejected.connection.reconnect();
    expect(rejected.provider.connect).not.toHaveBeenCalled();

    const closed = setup();
    closed.connection.destroy();
    closed.connection.reconnect();
    expect(closed.provider.connect).not.toHaveBeenCalled();
  });

  it("닫으면 예약한 재시도를 지우고 공급자와 기기 저장을 닫는다", () => {
    const t = setup();
    t.events.onAuthenticationFailed({ reason: "document-unavailable" });
    t.connection.destroy();
    vi.advanceTimersByTime(60_000);
    expect(t.provider.authenticate).not.toHaveBeenCalled();
    expect(t.provider.destroy).toHaveBeenCalled();
    expect(t.local.destroy).toHaveBeenCalled();
  });
});

describe("connectPage", () => {
  it("핀 페이지 이름으로 연결하고, 기기 저장과 서버보다 먼저 문서를 준비한다", () => {
    const calls: string[] = [];
    let name: string | undefined;
    const connection = connectPage({
      name: "page:t-1:p-1",
      token: "jwt",
      url: "ws://localhost:5173/realtime",
      persistLocally: true,
      prepare: (doc) => {
        calls.push("prepare");
        doc.getMap("ready").set("ok", true);
      },
      createLocalStore: (storeName, doc) => {
        calls.push(
          `local ${storeName} ${String(doc.getMap("ready").get("ok"))}`,
        );
        return {
          whenSynced: Promise.resolve(),
          destroy: () => Promise.resolve(),
        };
      },
      createProvider: (options) => {
        calls.push("provider");
        name = options.name;
        return {
          isSynced: false,
          authenticate: () => Promise.resolve(),
          connect: () => Promise.resolve(),
          destroy: () => undefined,
        };
      },
    });
    expect(calls).toEqual([
      "prepare",
      "local tripcanvas.page:t-1:p-1 true",
      "provider",
    ]);
    expect(name).toBe("page:t-1:p-1");
    connection.destroy();
  });
});

describe("retryDelay", () => {
  it("1초부터 두 배씩 늘려 30초에서 멈춘다", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(retryDelay)).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ]);
  });
});
