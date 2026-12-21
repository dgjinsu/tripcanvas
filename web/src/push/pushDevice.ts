// 이 기기에서 여행의 댓글 알림을 켜고 끈다(결정 0092).
//
// 브라우저의 푸시 구독은 사이트에 하나다. 여러 여행이 같은 구독을 쓰고, 서버에는 여행마다 한 줄씩 적는다.
// 그래서 한 여행에서 끌 때 브라우저의 구독은 그대로 두고 그 여행의 줄만 지운다.
// 브라우저와 API는 바꿔 끼울 수 있다. 시험은 가짜를 넘긴다.
import type { PushDevice, PushPrefs } from "../api/endpoints";
import { readStoredToken, type KeyValueStorage } from "../auth/tokenStorage";

const PREFS_PREFIX = "tripcanvas.push.";
/** 서비스 워커가 준비되기를 이만큼 기다린다. 등록하지 못한 화면이면 끝나지 않는다 */
const READY_TIMEOUT_MS = 10_000;

export const PUSH_OFF: PushPrefs = { mentions: false, comments: false };
export const PUSH_DEFAULT: PushPrefs = { mentions: true, comments: true };

/** 이 기기에서 켠 그 여행의 알림 종류. 여행에서 나가거나 여행을 지우면 지운다 */
export function pushPrefsKey(tripId: string): string {
  return PREFS_PREFIX + tripId;
}

export function readPushPrefs(
  storage: KeyValueStorage,
  tripId: string,
): PushPrefs | null {
  try {
    const raw = storage.getItem(pushPrefsKey(tripId));
    if (raw === null) {
      return null;
    }
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) {
      return null;
    }
    const { mentions, comments } = value as Record<string, unknown>;
    const prefs = { mentions: mentions === true, comments: comments === true };
    return isOn(prefs) ? prefs : null;
  } catch {
    return null;
  }
}

function writePushPrefs(
  storage: KeyValueStorage,
  tripId: string,
  prefs: PushPrefs,
): void {
  try {
    if (isOn(prefs)) {
      storage.setItem(pushPrefsKey(tripId), JSON.stringify(prefs));
    } else {
      storage.removeItem(pushPrefsKey(tripId));
    }
  } catch {
    // 적지 못하면 다음에 열 때 다시 적지 않을 뿐이다.
  }
}

export function isOn(prefs: PushPrefs): boolean {
  return prefs.mentions || prefs.comments;
}

// --- 이 브라우저가 받을 수 있나 ---

/**
 * - `ready`: 켤 수 있다
 * - `ios-browser`: 아이폰·아이패드의 브라우저 탭이다. 홈 화면에 추가한 앱에서만 받는다
 * - `ios-old`: 홈 화면 앱이지만 iOS가 16.4보다 낮다
 * - `unsupported`: 이 브라우저는 웹 푸시가 없다
 * - `dev`: 개발 서버다. 서비스 워커가 없다
 */
export type PushSupport =
  "ready" | "ios-browser" | "ios-old" | "unsupported" | "dev";

export interface BrowserFacts {
  userAgent: string;
  platform: string;
  maxTouchPoints: number;
  /** 홈 화면에 추가한 앱으로 열었다 */
  standalone: boolean;
  serviceWorker: boolean;
  pushManager: boolean;
  notification: boolean;
  /** 빌드한 화면이다 */
  production: boolean;
}

function isAppleMobile(facts: BrowserFacts): boolean {
  // 아이패드는 데스크톱 사파리처럼 맥이라고 알린다. 터치로 가린다.
  return (
    /iPhone|iPad|iPod/.test(facts.userAgent) ||
    (facts.platform === "MacIntel" && facts.maxTouchPoints > 1)
  );
}

export function pushSupport(facts: BrowserFacts): PushSupport {
  const apis = facts.serviceWorker && facts.pushManager && facts.notification;
  if (isAppleMobile(facts)) {
    if (!facts.standalone) {
      return "ios-browser";
    }
    if (!apis) {
      return "ios-old";
    }
  }
  if (!apis) {
    return "unsupported";
  }
  return facts.production ? "ready" : "dev";
}

/** 지금 브라우저. 화면에서만 부른다 */
export function browserFacts(): BrowserFacts {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  const win = typeof window === "undefined" ? undefined : window;
  return {
    userAgent: nav?.userAgent ?? "",
    platform: nav?.platform ?? "",
    maxTouchPoints: nav?.maxTouchPoints ?? 0,
    standalone:
      win?.matchMedia?.("(display-mode: standalone)").matches === true ||
      (nav as { standalone?: boolean } | undefined)?.standalone === true,
    serviceWorker: nav !== undefined && "serviceWorker" in nav,
    pushManager: win !== undefined && "PushManager" in win,
    notification: win !== undefined && "Notification" in win,
    production: import.meta.env.PROD,
  };
}

// --- 켜고 끄기 ---

export type Permission = "default" | "granted" | "denied";

export interface SubscriptionLike {
  endpoint: string;
  options?: { applicationServerKey?: ArrayBuffer | null };
  toJSON: () => { endpoint?: string; keys?: Record<string, string> };
  unsubscribe: () => Promise<boolean>;
}

export interface PushManagerLike {
  getSubscription: () => Promise<SubscriptionLike | null>;
  subscribe: (options: {
    userVisibleOnly: true;
    applicationServerKey: Uint8Array<ArrayBuffer>;
  }) => Promise<SubscriptionLike>;
}

export interface PushBrowser {
  permission: () => Permission;
  /** 사람이 누른 그 자리에서 불러야 한다. 앞에 기다림이 있으면 사파리가 묻지 않는다 */
  requestPermission: () => Promise<Permission>;
  /** 서비스 워커의 푸시. 준비되지 않으면 던진다 */
  pushManager: () => Promise<PushManagerLike>;
}

export interface PushServerApi {
  /** 서버의 공개 키. 서버에 키가 없으면 null이다 */
  key: () => Promise<string | null>;
  save: (device: PushDevice, prefs: PushPrefs) => Promise<void>;
}

export interface PushDeps {
  tripId: string;
  api: PushServerApi;
  browser: PushBrowser;
  storage: KeyValueStorage;
}

/**
 * - `on`, `off`: 바꿨다
 * - `denied`: 브라우저가 알림을 막았다
 * - `server-off`: 서버에 키가 없다
 * - `failed`: 구독이나 서버에 적기가 실패했다
 */
export type PushChange = "on" | "off" | "denied" | "server-off" | "failed";

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sameBytes(a: ArrayBuffer, b: Uint8Array): boolean {
  const left = new Uint8Array(a);
  return left.length === b.length && left.every((byte, i) => byte === b[i]);
}

/** 브라우저의 구독. 서버 키가 바뀌었으면 끊고 새로 받는다 */
async function subscription(
  manager: PushManagerLike,
  key: string,
): Promise<SubscriptionLike> {
  const serverKey = base64UrlToBytes(key);
  const current = await manager.getSubscription();
  const currentKey = current?.options?.applicationServerKey;
  if (current && (!currentKey || sameBytes(currentKey, serverKey))) {
    return current;
  }
  if (current) {
    await current.unsubscribe();
  }
  return manager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: serverKey,
  });
}

function deviceOf(sub: SubscriptionLike): PushDevice | null {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!p256dh || !auth) {
    return null;
  }
  return { endpoint: sub.endpoint, keys: { p256dh, auth } };
}

/** 이 기기의 구독을 서버에 적는다. 권한이 이미 있어야 한다 */
async function subscribeAndSave(
  deps: PushDeps,
  prefs: PushPrefs,
): Promise<PushChange> {
  const key = await deps.api.key();
  if (key === null) {
    return "server-off";
  }
  const manager = await deps.browser.pushManager();
  const device = deviceOf(await subscription(manager, key));
  if (device === null) {
    return "failed";
  }
  await deps.api.save(device, prefs);
  writePushPrefs(deps.storage, deps.tripId, prefs);
  return "on";
}

/**
 * 알림 받기. 사람이 누른 그 자리에서 부른다. 권한을 아직 묻지 않았으면 가장 먼저 묻는다.
 * `prefs`가 둘 다 꺼져 있으면 끈다.
 */
export async function changePush(
  deps: PushDeps,
  prefs: PushPrefs,
): Promise<PushChange> {
  if (!isOn(prefs)) {
    return turnOffPush(deps);
  }
  // 묻는 것이 이 함수의 첫 기다림이어야 한다.
  const asked =
    deps.browser.permission() === "default"
      ? deps.browser.requestPermission()
      : Promise.resolve(deps.browser.permission());
  try {
    if ((await asked) !== "granted") {
      return "denied";
    }
    return await subscribeAndSave(deps, prefs);
  } catch {
    return "failed";
  }
}

/** 이 여행의 알림을 이 기기에서 끈다. 브라우저의 구독은 다른 여행이 쓰므로 둔다 */
export async function turnOffPush(deps: PushDeps): Promise<PushChange> {
  try {
    const manager = await deps.browser.pushManager();
    const current = await manager.getSubscription();
    if (current) {
      await deps.api.save({ endpoint: current.endpoint, keys: null }, PUSH_OFF);
    }
  } catch {
    // 서버의 줄은 푸시 서비스가 410을 줄 때 지워진다. 이 기기에서는 끈 것으로 둔다.
  }
  writePushPrefs(deps.storage, deps.tripId, PUSH_OFF);
  return "off";
}

/**
 * 여행을 열 때 이 기기에서 켜 둔 알림을 서버에 다시 적는다. 브라우저가 구독을 바꿨어도 따라간다.
 * 권한이 없어졌으면 이 기기의 기록을 지운다. 실패하면 조용히 둔다.
 */
export async function resyncPush(deps: PushDeps): Promise<void> {
  const prefs = readPushPrefs(deps.storage, deps.tripId);
  if (prefs === null) {
    return;
  }
  if (deps.browser.permission() !== "granted") {
    writePushPrefs(deps.storage, deps.tripId, PUSH_OFF);
    return;
  }
  try {
    await subscribeAndSave(deps, prefs);
  } catch {
    // 다음에 열 때 다시 적는다.
  }
}

/**
 * 로그아웃할 때 이 기기에서 켜 둔 그 여행들의 알림을 끈다. 같은 기기를 다른 사람이 쓸 수 있다.
 * 토큰을 지우기 전에 부른다. 토큰은 여기서 바로 읽고, 서버에 알리는 것은 뒤에서 한다.
 */
export function turnOffPushOnLogout(
  tripIds: readonly string[],
  deps: {
    storage: KeyValueStorage;
    browser: PushBrowser;
    save: (
      tripId: string,
      token: string,
      device: PushDevice,
      prefs: PushPrefs,
    ) => Promise<void>;
  },
): Promise<void> {
  const targets: { tripId: string; token: string }[] = [];
  for (const tripId of tripIds) {
    if (readPushPrefs(deps.storage, tripId) === null) {
      continue;
    }
    const stored = readStoredToken(deps.storage, tripId);
    writePushPrefs(deps.storage, tripId, PUSH_OFF);
    if (stored) {
      targets.push({ tripId, token: stored.token });
    }
  }
  if (targets.length === 0) {
    return Promise.resolve();
  }
  return (async () => {
    try {
      const manager = await deps.browser.pushManager();
      const current = await manager.getSubscription();
      if (!current) {
        return;
      }
      const device = { endpoint: current.endpoint, keys: null };
      await Promise.allSettled(
        targets.map(({ tripId, token }) =>
          deps.save(tripId, token, device, PUSH_OFF),
        ),
      );
    } catch {
      // 서버의 줄은 푸시 서비스가 410을 줄 때 지워진다.
    }
  })();
}

/** 진짜 브라우저. 서비스 워커가 없거나 준비되지 않으면 `pushManager`가 던진다 */
export function realPushBrowser(): PushBrowser {
  return {
    permission: () =>
      typeof Notification === "undefined" ? "denied" : Notification.permission,
    requestPermission: () =>
      typeof Notification === "undefined"
        ? Promise.resolve("denied")
        : Notification.requestPermission(),
    pushManager: async () => {
      const ready = navigator.serviceWorker.ready;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("서비스 워커가 준비되지 않았다")),
          READY_TIMEOUT_MS,
        );
      });
      try {
        const registration = await Promise.race([ready, timeout]);
        return registration.pushManager;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
