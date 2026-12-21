import { describe, expect, it, vi } from "vitest";
import type { PushDevice, PushPrefs } from "../api/endpoints";
import { saveToken, tokenKey } from "../auth/tokenStorage";
import { makeToken, MemoryStorage } from "../test/helpers";
import {
  base64UrlToBytes,
  changePush,
  PUSH_DEFAULT,
  pushPrefsKey,
  pushSupport,
  readPushPrefs,
  resyncPush,
  turnOffPush,
  turnOffPushOnLogout,
  type BrowserFacts,
  type Permission,
  type PushManagerLike,
  type SubscriptionLike,
} from "./pushDevice";

const TRIP = "trip-1";
/** RFC 8291 부록의 서버 공개 키. 모양만 맞으면 된다 */
const KEY =
  "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const NEW_KEY =
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";

function fakeSubscription(endpoint: string, key: string): SubscriptionLike {
  return {
    endpoint,
    options: { applicationServerKey: base64UrlToBytes(key).buffer },
    toJSON: () => ({ endpoint, keys: { p256dh: "p-" + endpoint, auth: "a" } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
}

interface SetupOptions {
  permission?: Permission;
  answer?: Permission;
  key?: string | null;
  current?: SubscriptionLike | null;
}

function setup({
  permission = "default",
  answer = "granted",
  key = KEY,
  current = null,
}: SetupOptions = {}) {
  let granted = permission;
  let subscribed = current;
  let made = 0;
  const saved: { device: PushDevice; prefs: PushPrefs }[] = [];
  const manager: PushManagerLike = {
    getSubscription: () => Promise.resolve(subscribed),
    subscribe: vi.fn((options: Parameters<PushManagerLike["subscribe"]>[0]) => {
      made += 1;
      const bytes = options.applicationServerKey;
      const sub = fakeSubscription(`https://push.example/${made}`, KEY);
      sub.options = { applicationServerKey: bytes.buffer };
      subscribed = sub;
      return Promise.resolve(sub);
    }),
  };
  const requestPermission = vi.fn(() => {
    granted = answer;
    return Promise.resolve(answer);
  });
  const storage = new MemoryStorage();
  const deps = {
    tripId: TRIP,
    storage,
    api: {
      key: vi.fn(() => Promise.resolve(key)),
      save: vi.fn((device: PushDevice, prefs: PushPrefs) => {
        saved.push({ device, prefs });
        return Promise.resolve();
      }),
    },
    browser: {
      permission: () => granted,
      requestPermission,
      pushManager: () => Promise.resolve(manager),
    },
  };
  return { deps, saved, storage, manager, requestPermission };
}

describe("changePush", () => {
  it("권한을 묻고 구독한 뒤 서버와 이 기기에 적는다", async () => {
    const t = setup();

    await expect(changePush(t.deps, PUSH_DEFAULT)).resolves.toBe("on");

    expect(t.requestPermission).toHaveBeenCalledOnce();
    expect(t.saved).toEqual([
      {
        device: {
          endpoint: "https://push.example/1",
          keys: { p256dh: "p-https://push.example/1", auth: "a" },
        },
        prefs: PUSH_DEFAULT,
      },
    ]);
    expect(readPushPrefs(t.storage, TRIP)).toEqual(PUSH_DEFAULT);
  });

  it("권한을 묻는 것이 첫 기다림이다. 사파리는 누른 자리에서만 묻는다", async () => {
    const t = setup();
    const order: string[] = [];
    t.requestPermission.mockImplementation(() => {
      order.push("ask");
      return Promise.resolve("granted");
    });
    t.deps.api.key.mockImplementation(() => {
      order.push("key");
      return Promise.resolve(KEY);
    });

    const pending = changePush(t.deps, PUSH_DEFAULT);
    expect(order).toEqual(["ask"]);
    await pending;
    expect(order).toEqual(["ask", "key"]);
  });

  it("거절하면 denied이고 아무것도 적지 않는다. 이미 막혀 있으면 묻지 않는다", async () => {
    const asked = setup({ answer: "denied" });
    await expect(changePush(asked.deps, PUSH_DEFAULT)).resolves.toBe("denied");
    expect(asked.saved).toEqual([]);

    const blocked = setup({ permission: "denied" });
    await expect(changePush(blocked.deps, PUSH_DEFAULT)).resolves.toBe(
      "denied",
    );
    expect(blocked.requestPermission).not.toHaveBeenCalled();
    expect(readPushPrefs(blocked.storage, TRIP)).toBeNull();
  });

  it("서버에 키가 없으면 server-off다. 구독하지 않는다", async () => {
    const t = setup({ key: null });

    await expect(changePush(t.deps, PUSH_DEFAULT)).resolves.toBe("server-off");

    expect(t.manager.subscribe).not.toHaveBeenCalled();
    expect(readPushPrefs(t.storage, TRIP)).toBeNull();
  });

  it("서버에 적지 못하면 failed이고 이 기기에도 적지 않는다", async () => {
    const t = setup();
    t.deps.api.save.mockRejectedValueOnce(new Error("서버 꺼짐"));

    await expect(changePush(t.deps, PUSH_DEFAULT)).resolves.toBe("failed");

    expect(readPushPrefs(t.storage, TRIP)).toBeNull();
  });

  it("다른 여행이 받은 구독이 있으면 그대로 쓴다", async () => {
    const t = setup({
      permission: "granted",
      current: fakeSubscription("https://push.example/old", KEY),
    });

    await changePush(t.deps, { mentions: true, comments: false });

    expect(t.manager.subscribe).not.toHaveBeenCalled();
    expect(t.saved[0]?.device.endpoint).toBe("https://push.example/old");
    expect(t.saved[0]?.prefs).toEqual({ mentions: true, comments: false });
  });

  it("서버 키가 바뀌었으면 옛 구독을 끊고 새로 받는다", async () => {
    const old = fakeSubscription("https://push.example/old", NEW_KEY);
    const t = setup({ permission: "granted", current: old });

    await changePush(t.deps, PUSH_DEFAULT);

    expect(old.unsubscribe).toHaveBeenCalledOnce();
    expect(t.saved[0]?.device.endpoint).toBe("https://push.example/1");
  });

  it("둘 다 끄면 서버의 줄을 지우고 이 기기의 기록도 지운다. 브라우저 구독은 둔다", async () => {
    const current = fakeSubscription("https://push.example/old", KEY);
    const t = setup({ permission: "granted", current });
    await changePush(t.deps, PUSH_DEFAULT);

    await expect(
      changePush(t.deps, { mentions: false, comments: false }),
    ).resolves.toBe("off");

    expect(t.saved.at(-1)).toEqual({
      device: { endpoint: "https://push.example/old", keys: null },
      prefs: { mentions: false, comments: false },
    });
    expect(current.unsubscribe).not.toHaveBeenCalled();
    expect(t.storage.getItem(pushPrefsKey(TRIP))).toBeNull();
  });
});

describe("turnOffPush", () => {
  it("서버에 닿지 못해도 이 기기에서는 끈다", async () => {
    const t = setup({
      permission: "granted",
      current: fakeSubscription("https://push.example/old", KEY),
    });
    await changePush(t.deps, PUSH_DEFAULT);
    t.deps.api.save.mockRejectedValueOnce(new Error("끊김"));

    await expect(turnOffPush(t.deps)).resolves.toBe("off");

    expect(readPushPrefs(t.storage, TRIP)).toBeNull();
  });
});

describe("resyncPush", () => {
  it("이 기기에서 켰으면 지금 구독을 서버에 다시 적는다", async () => {
    const t = setup({ permission: "granted" });
    t.storage.setItem(
      pushPrefsKey(TRIP),
      JSON.stringify({ mentions: false, comments: true }),
    );

    await resyncPush(t.deps);

    expect(t.saved).toEqual([
      {
        device: expect.objectContaining({
          endpoint: "https://push.example/1",
        }) as PushDevice,
        prefs: { mentions: false, comments: true },
      },
    ]);
  });

  it("켜지 않았으면 아무것도 부르지 않는다", async () => {
    const t = setup({ permission: "granted" });

    await resyncPush(t.deps);

    expect(t.deps.api.key).not.toHaveBeenCalled();
  });

  it("권한이 없어졌으면 이 기기의 기록을 지운다. 묻지 않는다", async () => {
    const t = setup({ permission: "denied" });
    t.storage.setItem(pushPrefsKey(TRIP), JSON.stringify(PUSH_DEFAULT));

    await resyncPush(t.deps);

    expect(t.requestPermission).not.toHaveBeenCalled();
    expect(t.saved).toEqual([]);
    expect(readPushPrefs(t.storage, TRIP)).toBeNull();
  });

  it("실패해도 던지지 않고 기록을 남긴다", async () => {
    const t = setup({ permission: "granted" });
    t.storage.setItem(pushPrefsKey(TRIP), JSON.stringify(PUSH_DEFAULT));
    t.deps.api.key.mockRejectedValueOnce(new Error("끊김"));

    await expect(resyncPush(t.deps)).resolves.toBeUndefined();

    expect(readPushPrefs(t.storage, TRIP)).toEqual(PUSH_DEFAULT);
  });
});

describe("turnOffPushOnLogout", () => {
  it("켜 둔 여행만 그 여행의 토큰으로 끄고 기록을 지운다. 토큰은 바로 읽는다", async () => {
    const t = setup({
      permission: "granted",
      current: fakeSubscription("https://push.example/old", KEY),
    });
    const onToken = makeToken({ trip: "trip-on" });
    saveToken(t.storage, "trip-on", onToken);
    saveToken(t.storage, "trip-quiet", makeToken({ trip: "trip-quiet" }));
    t.storage.setItem(pushPrefsKey("trip-on"), JSON.stringify(PUSH_DEFAULT));
    const save = vi.fn(() => Promise.resolve());

    const pending = turnOffPushOnLogout(["trip-on", "trip-quiet"], {
      storage: t.storage,
      browser: t.deps.browser,
      save,
    });
    // 부른 쪽이 곧바로 토큰을 지운다.
    t.storage.removeItem(tokenKey("trip-on"));
    await pending;

    expect(save).toHaveBeenCalledExactlyOnceWith(
      "trip-on",
      onToken,
      { endpoint: "https://push.example/old", keys: null },
      { mentions: false, comments: false },
    );
  });

  it("켜 둔 여행이 없으면 브라우저를 보지 않는다", async () => {
    const pushManager = vi.fn(() => Promise.reject(new Error("없음")));

    await turnOffPushOnLogout(["trip-1"], {
      storage: new MemoryStorage(),
      browser: {
        permission: () => "granted",
        requestPermission: () => Promise.resolve("granted"),
        pushManager,
      },
      save: vi.fn(),
    });

    expect(pushManager).not.toHaveBeenCalled();
  });
});

describe("pushSupport", () => {
  const desktop: BrowserFacts = {
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    platform: "Win32",
    maxTouchPoints: 0,
    standalone: false,
    serviceWorker: true,
    pushManager: true,
    notification: true,
    production: true,
  };
  const iphone = {
    ...desktop,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    platform: "iPhone",
    maxTouchPoints: 5,
  };

  it("푸시가 있는 빌드 화면이면 ready, 개발 서버면 dev다", () => {
    expect(pushSupport(desktop)).toBe("ready");
    expect(pushSupport({ ...desktop, production: false })).toBe("dev");
  });

  it("푸시가 없으면 unsupported다", () => {
    expect(pushSupport({ ...desktop, pushManager: false })).toBe("unsupported");
  });

  it("아이폰 사파리 탭은 ios-browser, 홈 화면 앱은 ready다", () => {
    expect(
      pushSupport({ ...iphone, pushManager: false, notification: false }),
    ).toBe("ios-browser");
    expect(pushSupport({ ...iphone, standalone: true })).toBe("ready");
    expect(
      pushSupport({ ...iphone, standalone: true, pushManager: false }),
    ).toBe("ios-old");
  });

  it("맥이라고 알리는 아이패드도 아이폰과 같다", () => {
    expect(
      pushSupport({
        ...desktop,
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
    ).toBe("ios-browser");
  });
});
