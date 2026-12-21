import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type * as Y from "yjs";
import {
  createKakaoPin,
  pinMapOf,
  readPin,
  readPins,
  type Pin,
  type PinWriteContext,
} from "./pins";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 확정과 동선 항목은 결정 0021을 따른다.
//
// - 확정은 핀의 `confirmed`에 `{ by, at }` 한 값으로 쓴다.
// - 동선 항목은 `stops`에 핀 id를 키로, `{ day, order }` 한 값으로 쓴다. 한 핀은 동선에 한 번만 들어간다.
// - 확정할 때 Day를 고르면 같은 트랜잭션에서 그 Day 맨 뒤에 항목을 쓴다. `나중에 정하기`면 항목을 지운다.
// - 동선에는 확정 핀만 나온다. 확정이 아닌 핀, 숙소 핀, 기간 밖 Day, 모양이 틀린 항목은 읽을 때 거른다.
// - 숙소 핀은 확정하지 않는다. 숙소 확정은 `lodging`으로만 한다.

/** 동선 항목 값. Day 번호와 순서 키는 함께 바뀌므로 한 값으로 쓴다(원칙 3) */
export interface StopValue {
  day: number;
  order: string;
}

/** 확정 핀의 자리. Day가 없으면 `나중에 정하기`이거나 기간 밖 Day이거나 항목이 틀렸다 */
export interface Route {
  /** Day 번호 → 그 Day의 핀 id. 순서 키, 핀 id 순서다 */
  days: Map<number, string[]>;
  /** Day가 없는 확정 핀 id. 핀 목록 순서(만든 시각 순)다 */
  unscheduled: string[];
  /** 핀 id → Day 번호. Day가 있는 확정 핀만 있다 */
  dayOf: Map<string, number>;
}

/** 순서 키로 쓸 수 있는 문자열인지. fractional-indexing이 받는 모양이어야 그 뒤에 새 키를 지을 수 있다 */
export function isOrderKey(value: unknown): value is string {
  if (typeof value !== "string" || value === "") {
    return false;
  }
  try {
    generateKeyBetween(value, null);
    return true;
  } catch {
    return false;
  }
}

/** 모양이 맞는 동선 항목 값만 돌려준다. Day가 기간 안인지는 보지 않는다 */
function readStopValue(value: unknown): StopValue | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { day, order } = value as Record<string, unknown>;
  if (typeof day !== "number" || !Number.isInteger(day) || day < 1) {
    return null;
  }
  return isOrderKey(order) ? { day, order } : null;
}

/** 코드 단위로 비교한다. 순서 키는 localeCompare로 비교하면 안 된다 */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 확정했고 숙소 핀이 아니면 동선에 나올 수 있다 */
function routable(pin: Pin): boolean {
  return pin.confirmed !== undefined && pin.category !== "lodging";
}

/**
 * 확정 핀을 Day마다 나눈다. `dayCount`는 여행 기간의 Day 수다.
 * 같은 Day에서 순서 키가 같으면 핀 id로 한 번 더 정렬한다.
 */
export function readRoute(doc: Y.Doc, dayCount: number): Route {
  const { stops } = tripMaps(doc);
  const placed: { pinId: string; stop: StopValue }[] = [];
  const unscheduled: string[] = [];
  for (const pin of readPins(doc)) {
    if (!routable(pin)) {
      continue;
    }
    const stop = readStopValue(stops.get(pin.id));
    if (stop !== null && stop.day <= dayCount) {
      placed.push({ pinId: pin.id, stop });
    } else {
      unscheduled.push(pin.id);
    }
  }
  placed.sort(
    (a, b) =>
      a.stop.day - b.stop.day ||
      compareText(a.stop.order, b.stop.order) ||
      compareText(a.pinId, b.pinId),
  );
  const days = new Map<number, string[]>();
  const dayOf = new Map<string, number>();
  for (const { pinId, stop } of placed) {
    const list = days.get(stop.day) ?? [];
    list.push(pinId);
    days.set(stop.day, list);
    dayOf.set(pinId, stop.day);
  }
  return { days, unscheduled, dayOf };
}

/**
 * 그 Day 맨 뒤의 순서 키. 다른 핀의 모양이 맞는 항목을 모두 본다.
 * 확정이 아닌 핀의 항목도 본다. 나중에 다시 확정되면 같은 Day에서 겹치지 않게 하려고다.
 */
function keyAtEnd(doc: Y.Doc, pinId: string, day: number): string {
  let last: string | null = null;
  tripMaps(doc).stops.forEach((value, key) => {
    if (key === pinId) {
      return;
    }
    const stop = readStopValue(value);
    if (stop !== null && stop.day === day) {
      if (last === null || stop.order > last) {
        last = stop.order;
      }
    }
  });
  return generateKeyBetween(last, null);
}

function checkDay(day: number | null): void {
  if (day !== null && (!Number.isInteger(day) || day < 1)) {
    throw new RangeError("day: 1 이상의 정수이거나 null이어야 한다");
  }
}

/**
 * 핀의 항목을 Day 맨 뒤로 쓴다. day가 null이면 지운다. 트랜잭션 안에서 부른다.
 * 이미 그 Day에 있으면 그대로 둔다. 단 `fresh`면 늘 맨 뒤로 새로 쓴다.
 * 후보에 남은 낡은 항목(확정을 되돌리는 동안 남이 Day를 바꾼 것)의 자리를 다시 쓰지 않으려고다.
 */
function placeStop(
  doc: Y.Doc,
  pinId: string,
  day: number | null,
  fresh = false,
): void {
  const { stops } = tripMaps(doc);
  if (day === null) {
    if (stops.has(pinId)) {
      stops.delete(pinId);
    }
    return;
  }
  const current = readStopValue(stops.get(pinId));
  if (!fresh && current?.day === day) {
    return;
  }
  const next: StopValue = { day, order: keyAtEnd(doc, pinId, day) };
  stops.set(pinId, next);
}

export interface ConfirmContext {
  participantId: string;
  origin: WriteOrigin;
  now?: () => number;
}

/**
 * 후보를 확정한다. `day`가 null이면 `나중에 정하기`다. 한 트랜잭션에서 확정과 동선 항목을 쓴다.
 * 이미 확정한 핀이면 확정한 사람과 시각을 새로 쓰고 Day를 맞춘다.
 * 핀이 없거나 숙소 핀이나 자리면 false고 아무것도 쓰지 않는다. 숙소 핀은 `lodging`으로 확정하고, 자리는 늘 확정이다.
 */
export function confirmPin(
  doc: Y.Doc,
  pinId: string,
  day: number | null,
  ctx: ConfirmContext,
): boolean {
  checkDay(day);
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  const pin = readPin(doc, pinId);
  const map = pinMapOf(doc, pinId);
  if (pin === null || map === null || pin.category === "lodging" || pin.slot) {
    return false;
  }
  const at = ctx.now ? ctx.now() : Date.now();
  // 후보를 확정할 때는 남아 있던 항목이 같은 Day여도 맨 뒤로 새로 넣는다(결정 0021).
  const wasCandidate = pin.confirmed === undefined;
  doc.transact(() => {
    map.set("confirmed", { by: ctx.participantId, at });
    placeStop(doc, pinId, day, wasCandidate);
  }, ctx.origin);
  return true;
}

/**
 * 검색한 장소를 `day`의 맨 뒤에 바로 넣는다. 핀 만들기와 확정을 한 트랜잭션에서 써서 되돌리기 한 번에 사라진다.
 * 남과 동시에 넣어도 핀 id가 달라 섞이지 않는다. 새 핀 id를 돌려준다.
 */
export function addPlaceToDay(
  doc: Y.Doc,
  place: { placeId: string; query: string },
  day: number,
  ctx: PinWriteContext,
): string {
  checkDay(day);
  return doc.transact(() => {
    const id = createKakaoPin(doc, place, ctx);
    confirmPin(doc, id, day, ctx);
    return id;
  }, ctx.origin);
}

/**
 * 확정한 핀의 Day를 바꾼다. 새 Day의 맨 뒤로 간다. `day`가 null이면 Day를 뺀다.
 * 확정이 아니거나 숙소 핀이거나 핀이 없으면 false다. 같은 Day면 아무것도 쓰지 않는다.
 */
export function setPinDay(
  doc: Y.Doc,
  pinId: string,
  day: number | null,
  origin: WriteOrigin,
): boolean {
  checkDay(day);
  const pin = readPin(doc, pinId);
  if (pin === null || !routable(pin)) {
    return false;
  }
  const { stops } = tripMaps(doc);
  const current = readStopValue(stops.get(pinId));
  if (day === null ? !stops.has(pinId) : current?.day === day) {
    return true;
  }
  doc.transact(() => placeStop(doc, pinId, day), origin);
  return true;
}

/** 한 Day에서 동선에 나오는 항목. 순서 키, 핀 id 순서다. `skip`은 빼고 센다 */
export function visibleStops(
  doc: Y.Doc,
  day: number,
  skip: string,
): { pinId: string; order: string }[] {
  const { stops } = tripMaps(doc);
  const list: { pinId: string; order: string }[] = [];
  for (const pin of readPins(doc)) {
    if (pin.id === skip || !routable(pin)) {
      continue;
    }
    const stop = readStopValue(stops.get(pin.id));
    if (stop !== null && stop.day === day) {
      list.push({ pinId: pin.id, order: stop.order });
    }
  }
  return list.sort(
    (a, b) => compareText(a.order, b.order) || compareText(a.pinId, b.pinId),
  );
}

/**
 * 옮길 자리. `before` 뒤가 먼저고, `before`가 그 Day에 없으면 `after` 앞이다.
 * 둘 다 없으면 `before`가 null일 때 맨 앞, 아니면 맨 뒤다.
 * 화면이 본 이웃을 그사이 남이 옮기거나 지웠을 수 있어서 남은 쪽을 따른다.
 */
function targetIndex(
  list: readonly { pinId: string }[],
  before: string | null,
  after: string | null,
): number {
  const ids = list.map((s) => s.pinId);
  const b = before === null ? -1 : ids.indexOf(before);
  if (b >= 0) {
    return b + 1;
  }
  const a = after === null ? -1 : ids.indexOf(after);
  if (a >= 0) {
    return a;
  }
  return before === null ? 0 : ids.length;
}

/**
 * 확정 핀을 `day`의 `before`와 `after` 사이로 옮긴다. 같은 Day 안에서 순서를 바꿀 때도, 다른 Day로 옮길 때도 쓴다.
 * `before`는 바로 앞에 올 핀 id(맨 앞이면 null), `after`는 바로 뒤에 올 핀 id(맨 뒤면 null)다.
 *
 * - 새 순서 키는 두 이웃의 순서 키 사이에 짓는다. 다른 항목은 건드리지 않는다.
 * - 이웃의 키가 같으면(동시에 같은 자리에 넣었거나 되돌리기로 돌아옴) 사이에 키를 지을 수 없다.
 *   그때는 앞 이웃과 키가 같은 뒤쪽 항목들의 키를 같은 트랜잭션에서 다시 짓는다(docs/realtime.md의 '순서').
 * - 자리가 그대로면 아무것도 쓰지 않는다.
 *
 * 핀이 없거나 확정이 아니거나 숙소 핀이면 false다.
 */
export function moveStop(
  doc: Y.Doc,
  pinId: string,
  day: number,
  before: string | null,
  after: string | null,
  origin: WriteOrigin,
): boolean {
  checkDay(day);
  const pin = readPin(doc, pinId);
  if (pin === null || !routable(pin)) {
    return false;
  }
  const { stops } = tripMaps(doc);
  const list = visibleStops(doc, day, pinId);
  const index = targetIndex(list, before, after);
  const prev = list[index - 1] ?? null;

  const current = readStopValue(stops.get(pinId));
  if (current?.day === day) {
    // 지금 자리와 같으면 쓰지 않는다. 지금 자리는 이 핀을 넣은 목록에서 앞뒤 이웃으로 본다.
    const withPin = visibleStops(doc, day, "");
    const at = withPin.findIndex((s) => s.pinId === pinId);
    if (
      at >= 0 &&
      (withPin[at - 1]?.pinId ?? null) === (prev?.pinId ?? null) &&
      (withPin[at + 1]?.pinId ?? null) === (list[index]?.pinId ?? null)
    ) {
      return true;
    }
  }

  // 앞 이웃과 키가 같은 뒤쪽 항목들은 새 키 뒤로 다시 짓는다. 키가 더 큰 첫 항목이 위쪽 경계다.
  const lower = prev?.order ?? null;
  let end = index;
  while (end < list.length && lower !== null && list[end]!.order <= lower) {
    end += 1;
  }
  const upper = list[end]?.order ?? null;
  const rekeyed = list.slice(index, end);
  const keys = generateNKeysBetween(lower, upper, rekeyed.length + 1);

  doc.transact(() => {
    stops.set(pinId, { day, order: keys[0]! } satisfies StopValue);
    rekeyed.forEach((stop, i) => {
      stops.set(stop.pinId, { day, order: keys[i + 1]! } satisfies StopValue);
    });
  }, origin);
  return true;
}

/**
 * 핀을 `day`의 `before`와 `after` 사이에 놓는다(보드 보기, 결정 0038). 후보면 확정까지 한 트랜잭션에서 쓴다.
 * 이미 확정한 핀이면 자리만 옮기고 확정한 사람과 시각은 그대로 둔다. 끄는 사이 남이 확정했을 때도 같다.
 * 이웃을 고르는 규칙은 moveStop과 같다. 핀이 없거나 숙소 핀이면 false고 아무것도 쓰지 않는다.
 */
export function placePin(
  doc: Y.Doc,
  pinId: string,
  day: number,
  before: string | null,
  after: string | null,
  ctx: ConfirmContext,
): boolean {
  checkDay(day);
  const pin = readPin(doc, pinId);
  if (pin === null || pin.category === "lodging") {
    return false;
  }
  if (pin.confirmed !== undefined) {
    return moveStop(doc, pinId, day, before, after, ctx.origin);
  }
  // 안쪽 트랜잭션은 바깥 것에 합쳐진다. 되돌리기 한 번에 후보로 돌아간다.
  doc.transact(() => {
    confirmPin(doc, pinId, day, ctx);
    moveStop(doc, pinId, day, before, after, ctx.origin);
  }, ctx.origin);
  return true;
}

/**
 * 확정을 되돌려 후보로 만든다. 한 트랜잭션에서 확정과 동선 항목을 지운다.
 * 핀이 없거나 자리면 false다. 확정이 아니어도 남은 동선 항목이 있으면 지운다.
 */
export function unconfirmPin(
  doc: Y.Doc,
  pinId: string,
  origin: WriteOrigin,
): boolean {
  const map = pinMapOf(doc, pinId);
  if (map === null || readPin(doc, pinId)?.slot) {
    return false;
  }
  const { stops } = tripMaps(doc);
  if (!map.has("confirmed") && !stops.has(pinId)) {
    return true;
  }
  doc.transact(() => {
    if (map.has("confirmed")) {
      map.delete("confirmed");
    }
    if (stops.has(pinId)) {
      stops.delete(pinId);
    }
  }, origin);
  return true;
}

/** 동선 항목이나 핀이 바뀌면 부른다. 확정과 카테고리도 동선에 들어가는지를 바꾸므로 핀은 깊게 본다. 끄는 함수를 돌려준다 */
export function observeRoute(doc: Y.Doc, listener: () => void): () => void {
  const { pins, stops } = tripMaps(doc);
  const handler = () => listener();
  stops.observe(handler);
  pins.observeDeep(handler);
  return () => {
    stops.unobserve(handler);
    pins.unobserveDeep(handler);
  };
}
