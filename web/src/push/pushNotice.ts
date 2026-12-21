// 받은 푸시로 띄울 알림을 정한다(결정 0092).
//
// 서비스 워커(sw/sw.js)가 쓴다. 빌드 때 vite.serviceWorker.ts가 이 파일을 묶어 dist/sw.js에 넣는다.
// 그래서 이 파일은 React, DOM, 다른 화면 코드를 가져오지 않는다.
// 받은 값은 믿지 않는다. 모양을 보고, 여는 주소는 id로 여기서 짓는다.

/** API 서버가 보내는 값의 모양. `v`가 다르면 띄우지 않는다 */
const PAYLOAD_VERSION = 1;
/** 여행 id. API 서버가 짓는 UUID다 */
const TRIP_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** 핀 id와 댓글 id. 문서의 키라서 서버도 이 모양만 받는다 */
const DOC_ID = /^[0-9A-Za-z_-]{1,64}$/;
/** 글이 이보다 길면 자른다. 서버가 120자로 자르지만 믿지 않는다 */
const TEXT_MAX = 200;

export type PushKind = "mention" | "comment";

export interface PushPayload {
  kind: PushKind;
  tripId: string;
  pinId: string;
  commentId: string;
  /** 여행 제목 */
  trip: string;
  /** 보낸 사람 이름 */
  sender: string;
  /** 장소 이름 */
  place: string;
  /** 서버가 지은 한 줄 */
  title: string;
  /** 댓글 글. 부른 사람은 `@이름`으로 바뀌어 있다 */
  body: string;
  /** 쓴 시각(밀리초) */
  at: number;
}

/** 알림에 붙여 두는 값. 같은 장소의 다음 알림이 읽어 합친다 */
export interface NoticeData {
  v: 1;
  tripId: string;
  pinId: string;
  /** 이 알림에 합친 댓글 수 */
  count: number;
  /** 합친 것 가운데 나를 부른 댓글이 있다 */
  mentioned: boolean;
}

export interface Notice {
  title: string;
  options: {
    body: string;
    tag: string;
    /** 같은 tag의 알림을 바꿀 때 다시 울릴지 */
    renotify: boolean;
    timestamp: number;
    lang: "ko";
    icon: string;
    badge: string;
    data: NoticeData;
  };
}

const ICON = "/icons/icon-192.png";

function text(value: unknown, max = TEXT_MAX): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed === "") {
    return null;
  }
  const chars = Array.from(trimmed);
  return chars.length > max ? chars.slice(0, max).join("") + "…" : trimmed;
}

/** 푸시로 받은 JSON을 읽는다. 모양이 틀리면 null이다 */
export function parsePushPayload(value: unknown): PushPayload | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const kind = raw.kind;
  const { tripId, pinId, commentId } = raw;
  const trip = text(raw.trip, 100);
  const sender = text(raw.sender, 50);
  const place = text(raw.place, 100);
  const title = text(raw.title);
  const body = text(raw.body);
  if (
    raw.v !== PAYLOAD_VERSION ||
    (kind !== "mention" && kind !== "comment") ||
    typeof tripId !== "string" ||
    !TRIP_ID.test(tripId) ||
    typeof pinId !== "string" ||
    !DOC_ID.test(pinId) ||
    typeof commentId !== "string" ||
    !DOC_ID.test(commentId) ||
    trip === null ||
    sender === null ||
    place === null ||
    title === null ||
    body === null
  ) {
    return null;
  }
  const at =
    typeof raw.at === "number" && Number.isFinite(raw.at) ? raw.at : Date.now();
  return {
    kind,
    tripId,
    pinId,
    commentId,
    trip,
    sender,
    place,
    title,
    body,
    at,
  };
}

/** 기기에는 장소 하나에 알림 하나다 */
export function noticeTag(tripId: string, pinId: string): string {
  return `${tripId}:${pinId}`;
}

/** 앞서 띄운 같은 장소의 알림에서 합칠 값을 읽는다. 우리 알림이 아니면 null이다 */
export function readNoticeData(value: unknown): NoticeData | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const { tripId, pinId, count } = raw;
  if (
    raw.v !== 1 ||
    typeof tripId !== "string" ||
    !TRIP_ID.test(tripId) ||
    typeof pinId !== "string" ||
    !DOC_ID.test(pinId) ||
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 1
  ) {
    return null;
  }
  return { v: 1, tripId, pinId, count, mentioned: raw.mentioned === true };
}

/**
 * 띄울 알림. `previous`는 기기에 남아 있는 같은 장소의 알림이다.
 * 남아 있으면 댓글 수를 더해 "…에 새 댓글이 N개 있어요"로 합치고 내용은 마지막 댓글로 바꾼다.
 * 마지막이 나를 부른 댓글이면 제목을 그대로 두고 다시 울린다. 새 댓글은 소리 없이 바꾼다.
 */
export function buildNotice(
  payload: PushPayload,
  previous: NoticeData | null,
): Notice {
  const count = (previous?.count ?? 0) + 1;
  const mention = payload.kind === "mention";
  const mentioned = mention || (previous?.mentioned ?? false);
  const quote = `“${payload.body}”`;
  let title = payload.title;
  let body = `${quote}\n${payload.trip}`;
  if (count > 1 && mention) {
    body = `${quote}\n${payload.trip} · 이 장소 새 댓글 ${count}개`;
  } else if (count > 1) {
    title = mentioned
      ? `${payload.place}에 나를 부른 댓글을 포함해 새 댓글이 ${count}개 있어요`
      : `${payload.place}에 새 댓글이 ${count}개 있어요`;
    body = `${payload.sender}: ${payload.body}\n${payload.trip}`;
  }
  return {
    title,
    options: {
      body,
      tag: noticeTag(payload.tripId, payload.pinId),
      renotify: mention,
      timestamp: payload.at,
      lang: "ko",
      icon: ICON,
      badge: ICON,
      data: {
        v: 1,
        tripId: payload.tripId,
        pinId: payload.pinId,
        count,
        mentioned,
      },
    },
  };
}

/** 알림을 누르면 여는 주소. 알림에 든 주소가 아니라 id로 짓는다 */
export function noticeUrl(data: NoticeData): string {
  return `/trips/${data.tripId}?pin=${encodeURIComponent(data.pinId)}`;
}

/** 서비스 워커가 보는 창 하나 */
export interface WindowLike {
  url: string;
  visibilityState: string;
  focused: boolean;
}

function tripOf(url: string): string | null {
  try {
    const match = /^\/trips\/([^/]+)\/?$/.exec(new URL(url).pathname);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * 그 여행 화면이 보이고 초점이 있는 창이 있으면 알림을 띄우지 않는다.
 * 새 소식과 댓글 점으로 안다. 애플 푸시는 알림을 띄우지 않으면 구독을 끊어 늘 띄운다.
 */
export function watchingTrip(
  windows: readonly WindowLike[],
  tripId: string,
): boolean {
  return windows.some(
    (w) =>
      w.focused && w.visibilityState === "visible" && tripOf(w.url) === tripId,
  );
}

/**
 * 알림을 누르면 쓸 창. 그 여행 화면이 있으면 그 창(초점 있는 것 먼저), 없으면 아무 창이다.
 * 없으면 -1이고 새 창을 연다.
 */
export function pickWindow(
  windows: readonly WindowLike[],
  tripId: string,
): number {
  const order = (w: WindowLike) =>
    (tripOf(w.url) === tripId ? 0 : 2) + (w.focused ? 0 : 1);
  let best = -1;
  windows.forEach((w, index) => {
    if (best === -1 || order(w) < order(windows[best] as WindowLike)) {
      best = index;
    }
  });
  return best;
}

/** 서비스 워커가 창에 보내는 "이 장소 열기" */
export const OPEN_PIN_MESSAGE = "tripcanvas:open-pin";

export interface OpenPinMessage {
  type: typeof OPEN_PIN_MESSAGE;
  tripId: string;
  pinId: string;
}

export function openPinMessage(data: NoticeData): OpenPinMessage {
  return { type: OPEN_PIN_MESSAGE, tripId: data.tripId, pinId: data.pinId };
}

/** 창이 받은 메시지를 읽는다. 모양이 틀리면 null이다 */
export function readOpenPinMessage(value: unknown): OpenPinMessage | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  const { tripId, pinId } = raw;
  if (
    raw.type !== OPEN_PIN_MESSAGE ||
    typeof tripId !== "string" ||
    !TRIP_ID.test(tripId) ||
    typeof pinId !== "string" ||
    !DOC_ID.test(pinId)
  ) {
    return null;
  }
  return { type: OPEN_PIN_MESSAGE, tripId, pinId };
}

/**
 * 서비스 워커가 창에 지금 주소를 묻는 메시지. 창은 받은 포트로 `location.href`를 돌려준다.
 * 화면 안에서 옮긴 주소(`history.pushState`)는 서비스 워커의 `client.url`에 들지 않는다.
 */
export const WHERE_MESSAGE = "tripcanvas:where";

export function isWhereMessage(value: unknown): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>).type === WHERE_MESSAGE
  );
}

/** 창이 돌려준 주소. 같은 출처의 주소가 아니면 null이다 */
export function readWhereAnswer(value: unknown, origin: string): string | null {
  if (typeof value !== "string") {
    return null;
  }
  try {
    return new URL(value).origin === origin ? value : null;
  } catch {
    return null;
  }
}

/** 창이 옮겨 갈 주소 */
export function openPinUrl(message: OpenPinMessage): string {
  return noticeUrl({
    v: 1,
    tripId: message.tripId,
    pinId: message.pinId,
    count: 1,
    mentioned: false,
  });
}

/** 애플 푸시 주소인지. 애플은 알림을 띄우지 않은 푸시를 받아 주지 않는다 */
export function isApplePush(endpoint: string | null | undefined): boolean {
  if (!endpoint) {
    return false;
  }
  try {
    const host = new URL(endpoint).hostname;
    return host === "push.apple.com" || host.endsWith(".push.apple.com");
  } catch {
    return false;
  }
}
