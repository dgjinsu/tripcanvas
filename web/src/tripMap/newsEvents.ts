// 새 소식(결정 0067). 여행 문서에 이미 있는 "누가, 언제"만으로 계산한다. 문서에는 아무것도 쓰지 않는다.
// 순서 바꾸기, 메모 고치기는 누가 언제 했는지 문서에 없어서 나오지 않는다.
// 지우기는 지운 장소 기록(결정 0078)에서 읽는다. 되살리면 기록이 사라져 소식도 사라진다.
import type { PinComment } from "../collab/comments";
import type { DeletedPin } from "../collab/deletedPins";
import type { Lodging, LodgingStay } from "../collab/lodging";
import type { PackingCheck } from "../collab/packingChecks";
import type { Payment } from "../collab/payments";
import type { Pin } from "../collab/pins";
import type { Voter } from "../collab/votes";

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** 이보다 앞선 시각은 시계가 틀린 기기가 쓴 것으로 본다. 이 서비스가 없던 때다 */
const MIN_TIME = Date.UTC(2020, 0, 1);
/** Date가 다룰 수 있는 가장 큰 시각 */
const MAX_TIME = 8.64e15;
/** 내 시계보다 이만큼까지 앞선 시각은 방금 한 일로 본다. 더 앞서면 언제인지 모르는 것으로 본다 */
const AHEAD_MS = DAY_MS;
/** 한 사람이 이 간격 안에 이어서 한 일은 한 줄로 묶는다 */
const GROUP_GAP_MS = 60 * MINUTE_MS;

export type NewsKind =
  /** 후보로 넣음 */
  | "pin"
  /** 후보를 거치지 않고 동선에 넣음 */
  | "route"
  /** 투표로 정할 자리를 넣음 */
  | "slot"
  | "confirm"
  | "lodging"
  /** 자리에 갈 곳을 정함 */
  | "choice"
  | "comment"
  /** 댓글에서 나를 부름(결정 0075). 그 댓글은 `comment`로 따로 적지 않는다 */
  | "mention"
  | "vote"
  | "packing"
  /** 정산대로 보낸 돈을 적음(결정 0100). 누르면 가계부를 연다 */
  | "payment"
  /** 받은 사람이 보낸 돈을 받았다고 함. 받은 사람이 직접 적은 기록은 `payment` 하나로만 센다 */
  | "received"
  /** 장소를 지움. `pinId`는 지운 핀이라 카드가 없다. 누르면 지운 장소를 연다 */
  | "delete";

export interface NewsEvent {
  /** 봤는지 적을 때 쓰는 짧은 표시. 장소 이름이나 글은 들어 있지 않다 */
  key: string;
  kind: NewsKind;
  /** 한 참여자 id */
  by: string;
  /** 없거나 터무니없으면 null이다 */
  at: number | null;
  /** 누르면 카드를 열 핀. 준비물과 보낸 돈이면 null이다 */
  pinId: string | null;
  /** 댓글 글, 준비물 이름, 지운 장소 이름 */
  text?: string;
  commentId?: string;
  /** 숙소로 정한 밤 */
  nights?: number[];
  /** 보낸 돈의 보낸 사람, 받은 사람, 원 */
  payment?: { from: string; to: string; won: number };
}

/**
 * 글의 53비트 해시(cyrb53). 본 소식을 id 그대로 적으면 한 여행에 수백 KB가 되어 줄인다.
 * 본 것이 6,000개일 때 새 소식 하나가 우연히 겹칠 확률은 1조분의 1쯤이다.
 */
export function newsKey(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a =
    Math.imul(a ^ (a >>> 16), 2246822507) ^
    Math.imul(b ^ (b >>> 13), 3266489909);
  b =
    Math.imul(b ^ (b >>> 16), 2246822507) ^
    Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function sane(at: number | null): number | null {
  return at !== null && at >= MIN_TIME && at <= MAX_TIME ? at : null;
}

/** 최근 것부터. 시각을 모르는 것은 맨 뒤다 */
function compareEvents(a: NewsEvent, b: NewsEvent): number {
  const at = a.at ?? Number.NEGATIVE_INFINITY;
  const bt = b.at ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) {
    return at > bt ? -1 : 1;
  }
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * 남이 한 일. 최근 것부터다. 내가 한 일은 어느 기기에서 했든 뺀다.
 * 누가 했는지 모르는 값은 내 것인지도 알 수 없어서 뺀다.
 *
 * 확정과 숙소 확정은 다시 하면 새 소식이다. 그래서 표시에 시각을 넣는다.
 * 표와 준비물 체크는 취소하고 다시 해도 새 소식이 아니다. 시각을 넣지 않는다.
 */
export function readNews({
  pins,
  votes,
  comments,
  lodging,
  packing,
  payments = [],
  deleted,
  meId,
}: {
  pins: readonly Pin[];
  votes: ReadonlyMap<string, readonly Voter[]>;
  comments: ReadonlyMap<string, readonly PinComment[]>;
  lodging: Lodging;
  packing: readonly PackingCheck[];
  /** 정산대로 보낸 돈(결정 0100) */
  payments?: readonly Payment[];
  /** 지운 장소. 이름은 사람이 쓴 이름이나 검색어다(결정 0007) */
  deleted: readonly { pin: DeletedPin; label: string }[];
  meId: string;
}): NewsEvent[] {
  const events: NewsEvent[] = [];
  const add = (
    kind: NewsKind,
    by: string | null,
    at: number | null,
    pinId: string | null,
    id: string,
    more: Pick<NewsEvent, "text" | "commentId" | "nights" | "payment"> = {},
  ) => {
    if (by !== null && by !== meId) {
      const key = newsKey(id);
      events.push({ key, kind, by, at: sane(at), pinId, ...more });
    }
  };

  for (const pin of pins) {
    const { id, createdBy, createdAt, confirmed, slot } = pin;
    if (slot) {
      add("slot", createdBy, createdAt, id, `pin:${id}`);
      const { choice } = slot;
      if (choice) {
        const what = `${choice.pinId}:${choice.by}:${choice.at}`;
        add("choice", choice.by, choice.at, id, `choice:${id}:${what}`);
      }
      continue;
    }
    // Day에 바로 넣으면 만들기와 확정을 한 트랜잭션에서 쓴다. 두 줄로 적지 않는다.
    const direct =
      confirmed !== undefined &&
      confirmed.by === createdBy &&
      confirmed.at !== null &&
      createdAt !== null &&
      Math.abs(confirmed.at - createdAt) < 1000;
    add(direct ? "route" : "pin", createdBy, createdAt, id, `pin:${id}`);
    if (confirmed && !direct) {
      const what = `${confirmed.by}:${confirmed.at}`;
      add("confirm", confirmed.by, confirmed.at, id, `confirm:${id}:${what}`);
    }
  }
  for (const [pinId, voters] of votes) {
    for (const { participantId, at } of voters) {
      add("vote", participantId, at, pinId, `vote:${pinId}:${participantId}`);
    }
  }
  for (const [pinId, list] of comments) {
    for (const { id, by, at, text, mentions } of list) {
      // 나를 부른 댓글은 부름 하나로 적는다. 같은 댓글을 두 줄로 세지 않는다.
      // 나를 불렀는지는 쓸 때 정해져 바뀌지 않으니 표시는 댓글과 같다. 옛 화면에서 본 댓글도 본 것이다.
      const kind = mentions.includes(meId) ? "mention" : "comment";
      add(kind, by, at, pinId, `comment:${id}`, { text, commentId: id });
    }
  }
  // 한 번에 정한 밤은 한 일이다.
  const stays = new Map<string, { stay: LodgingStay; nights: number[] }>();
  for (const [night, stay] of lodging.nights) {
    const id = `lodging:${stay.pinId}:${stay.by}:${stay.at}`;
    const same = stays.get(id);
    if (same) {
      same.nights.push(night);
    } else {
      stays.set(id, { stay, nights: [night] });
    }
  }
  for (const [id, { stay, nights }] of stays) {
    add("lodging", stay.by, stay.at, stay.pinId, id, { nights });
  }
  for (const { itemId, text, by, at } of packing) {
    add("packing", by, at, null, `packing:${itemId}:${by}`, { text });
  }
  // 지우고 같은 차례로 다시 적으면 새 소식이다. 그래서 표시에 적은 시각을 넣는다.
  for (const { id, from, to, won, by, at, received } of payments) {
    const payment = { from, to, won };
    add("payment", by, at, null, `payment:${id}:${at}`, { payment });
    if (received !== null && by !== to) {
      add("received", to, received, null, `received:${id}:${at}`, {
        payment,
      });
    }
  }
  // 지웠다 되살린 뒤 다시 지우면 새 소식이다. 그래서 표시에 시각을 넣는다.
  for (const { pin, label } of deleted) {
    add("delete", pin.by, pin.at, pin.id, `delete:${pin.id}:${pin.at}`, {
      text: label,
    });
  }
  return events.sort(compareEvents);
}

export interface NewsGroup {
  /** 묶음의 가장 오래된 소식의 표시. 새 소식이 위에 붙어도 바뀌지 않는다 */
  id: string;
  /** 하나 이상이다. 최근 것부터다 */
  events: [NewsEvent, ...NewsEvent[]];
}

/** 한 줄로 묶을 수 있는 소식끼리 같은 값. 묶지 않는 소식은 null이다 */
function groupKey({ kind, by, pinId }: NewsEvent): string | null {
  switch (kind) {
    case "pin":
    case "route":
    case "vote":
    case "packing":
    case "delete":
      return `${kind}:${by}`;
    case "comment":
    case "mention":
      return `${kind}:${by}:${pinId}`;
    default:
      return null;
  }
}

/**
 * 한 사람이 한 시간 안에 이어서 넣은 장소, 표, 준비물 체크, 같은 장소의 댓글을 한 줄로 묶는다.
 * 사이에 다른 사람의 일이 끼어도 묶는다. `events`는 최근 것부터여야 한다.
 */
export function groupNews(events: readonly NewsEvent[]): NewsGroup[] {
  const groups: NewsGroup[] = [];
  const open = new Map<string, NewsGroup>();
  for (const event of events) {
    const key = groupKey(event);
    const group = key === null ? undefined : open.get(key);
    const last = group?.events.at(-1);
    if (
      group &&
      last &&
      (last.at === null || event.at === null
        ? last.at === event.at
        : last.at - event.at <= GROUP_GAP_MS)
    ) {
      group.events.push(event);
      group.id = event.key;
      continue;
    }
    const next: NewsGroup = { id: event.key, events: [event] };
    groups.push(next);
    if (key !== null) {
      open.set(key, next);
    }
  }
  return groups;
}

/** 나를 부른 줄과 나머지로 나눈다. 저마다의 순서는 그대로다(결정 0075) */
export function partitionMentions(groups: readonly NewsGroup[]): {
  mentions: NewsGroup[];
  rest: NewsGroup[];
} {
  const isMention = (group: NewsGroup) => group.events[0].kind === "mention";
  return {
    mentions: groups.filter(isMention),
    rest: groups.filter((group) => !isMention(group)),
  };
}

/** 화면에 적을 시각. 조금 앞선 시각은 지금으로 당기고, 많이 앞서거나 모르면 null이다 */
export function shownTime(at: number | null, now: number): number | null {
  return at === null || at > now + AHEAD_MS ? null : Math.min(at, now);
}

/** 내 시계와 이만큼 안에 한 일이 들어오면 눈앞에서 바뀐 것으로 본다 */
const LIVE_MS = 2 * MINUTE_MS;

/**
 * 화면을 보는 동안 들어온 소식. 새 소식으로 세지 않는다.
 * 나를 부른 댓글은 빼고 새 소식으로 남긴다. 다른 핀을 보는 동안 불리면 알아채지 못한다(결정 0075).
 * 끊겼던 사람의 일은 앞선 시각으로 늦게 온다. 한꺼번에 들어와 알아채기 어려우니 빼고 새 소식으로 남긴다.
 * 시계가 어긋난 기기의 일도 새 소식으로 남는다. 모르고 지나치는 것보다 한 번 더 보는 쪽을 고른다.
 */
export function liveNews(
  events: readonly NewsEvent[],
  before: ReadonlySet<string>,
  now: number,
): NewsEvent[] {
  return events.filter(
    (e) =>
      e.kind !== "mention" &&
      !before.has(e.key) &&
      e.at !== null &&
      Math.abs(e.at - now) <= LIVE_MS,
  );
}
