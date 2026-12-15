import type * as Y from "yjs";
import { readPin, type Pin } from "./pins";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 숙소 확정은 docs/realtime.md의 '숙소 확정'과 결정 0021, 0026을 따른다.
//
// - 숙소가 확정인지는 `lodging` 맵으로만 판단한다. 핀에 상태를 따로 적지 않는다(결정 0005).
// - 키는 밤 번호를 문자열로 쓴 것(`"1"`, `"2"`), 값은 `{ pinId, by, at }` 한 값이다.
// - 고른 밤들을 한 트랜잭션에서 쓴다. 되돌리기 한 번에 모두 돌아간다.
// - 동선 속 숙소(Day N의 시작은 N-1박째, 끝은 N박째)와 탈락은 저장하지 않고 계산한다.
// - 기간 밖 밤, 모양이 틀린 값, 지워진 핀, 숙소가 아닌 핀을 가리키는 값은 없는 것으로 읽는다. 지우지 않는다.

/** 한 밤의 숙소. 확정한 사람과 시각은 모양이 틀리면 null이다 */
export interface LodgingStay {
  pinId: string;
  by: string | null;
  at: number | null;
}

/** 읽은 숙소 확정 */
export interface Lodging {
  /** 여행의 밤 수. Day 수보다 하나 적다 */
  nightCount: number;
  /** 밤 번호(1부터) → 그 밤의 숙소. 기간 안이고 살아 있는 숙소 핀만 있다 */
  nights: Map<number, LodgingStay>;
}

/** 숙소 후보의 상태. 탈락은 모든 밤이 정해졌는데 어느 밤에도 뽑히지 않은 숙소다 */
export type LodgingState =
  | { status: "confirmed"; nights: number[] }
  | { status: "candidate" }
  | { status: "rejected" };

export interface LodgingContext {
  participantId: string;
  origin: WriteOrigin;
  now?: () => number;
}

/** Day 수에서 밤 수. 당일치기면 0이다 */
export function nightCountOf(dayCount: number): number {
  return Math.max(0, Math.floor(dayCount) - 1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `"1"`, `"2"`처럼 앞에 0이 없는 양의 정수만 밤 번호다. `"01"`과 `"1"`이 같은 밤으로 겹치지 않게 한다 */
function parseNight(key: string): number | null {
  if (!/^[1-9][0-9]{0,5}$/.test(key)) {
    return null;
  }
  return Number(key);
}

function readStay(value: unknown): LodgingStay | null {
  if (!isRecord(value)) {
    return null;
  }
  const { pinId, by, at } = value;
  if (typeof pinId !== "string" || pinId === "") {
    return null;
  }
  return {
    pinId,
    by: typeof by === "string" && by !== "" ? by : null,
    at: typeof at === "number" && Number.isFinite(at) ? at : null,
  };
}

function checkNights(nights: readonly number[]): number[] {
  if (nights.length === 0) {
    throw new RangeError("nights: 밤을 하나 이상 골라야 한다");
  }
  for (const night of nights) {
    if (!Number.isInteger(night) || night < 1 || night > 999_999) {
      throw new RangeError("nights: 1 이상의 정수여야 한다");
    }
  }
  return [...new Set(nights)].sort((a, b) => a - b);
}

/** 숙소 핀이고 살아 있으면 그 핀 */
function lodgingPin(doc: Y.Doc, pinId: string): Pin | null {
  const pin = readPin(doc, pinId);
  return pin !== null && pin.category === "lodging" ? pin : null;
}

/**
 * 밤마다 정한 숙소를 읽는다. `dayCount`는 여행 기간의 Day 수다.
 * 숙소 핀이 아닌 핀을 가리키는 값은 없는 것으로 본다. 확정한 뒤 남이 카테고리를 바꾼 경우다.
 * 카테고리를 다시 숙소로 바꾸면 돌아온다.
 */
export function readLodging(doc: Y.Doc, dayCount: number): Lodging {
  const nightCount = nightCountOf(dayCount);
  const nights = new Map<number, LodgingStay>();
  const alive = new Map<string, boolean>();
  tripMaps(doc).lodging.forEach((value, key) => {
    const night = parseNight(key);
    if (night === null || night > nightCount) {
      return;
    }
    const stay = readStay(value);
    if (stay === null) {
      return;
    }
    let ok = alive.get(stay.pinId);
    if (ok === undefined) {
      ok = lodgingPin(doc, stay.pinId) !== null;
      alive.set(stay.pinId, ok);
    }
    if (ok) {
      nights.set(night, stay);
    }
  });
  return {
    nightCount,
    nights: new Map([...nights].sort(([a], [b]) => a - b)),
  };
}

/**
 * 숙소 핀을 고른 밤들의 숙소로 확정한다. 고른 밤들을 한 트랜잭션에서 쓴다.
 * 그 밤에 다른 숙소가 있으면 바뀐다. 이미 이 숙소인 밤은 다시 쓰지 않는다.
 * 핀이 없거나 숙소 핀이 아니면 false고 아무것도 쓰지 않는다.
 * 밤이 비었거나 1 이상의 정수가 아니면 RangeError다. 기간 안인지는 화면이 고를 밤으로 막는다.
 */
export function confirmLodging(
  doc: Y.Doc,
  pinId: string,
  nights: readonly number[],
  ctx: LodgingContext,
): boolean {
  const picked = checkNights(nights);
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  if (lodgingPin(doc, pinId) === null) {
    return false;
  }
  const { lodging } = tripMaps(doc);
  const fresh = picked.filter(
    (night) => readStay(lodging.get(String(night)))?.pinId !== pinId,
  );
  if (fresh.length === 0) {
    return true;
  }
  const at = ctx.now ? ctx.now() : Date.now();
  doc.transact(() => {
    for (const night of fresh) {
      lodging.set(String(night), { pinId, by: ctx.participantId, at });
    }
  }, ctx.origin);
  return true;
}

/**
 * 고른 밤들에서 이 숙소의 확정을 되돌린다. 한 트랜잭션에서 쓴다.
 * 그 밤이 그사이 다른 숙소로 바뀌었으면 건드리지 않는다.
 * 핀이 없으면 false다. 지워진 핀의 값은 읽을 때 걸러지므로 치우지 않는다.
 */
export function unconfirmLodging(
  doc: Y.Doc,
  pinId: string,
  nights: readonly number[],
  origin: WriteOrigin,
): boolean {
  const picked = checkNights(nights);
  if (readPin(doc, pinId) === null) {
    return false;
  }
  const { lodging } = tripMaps(doc);
  const mine = picked.filter(
    (night) => readStay(lodging.get(String(night)))?.pinId === pinId,
  );
  if (mine.length > 0) {
    doc.transact(() => {
      for (const night of mine) {
        lodging.delete(String(night));
      }
    }, origin);
  }
  return true;
}

/**
 * 숙소 핀마다 확정, 후보, 탈락을 계산한다. 숙소가 아닌 핀은 결과에 없다.
 * 밤이 없는 여행(당일치기)에서는 아무 숙소도 탈락이 아니다.
 */
export function lodgingStates(
  pins: readonly Pin[],
  lodging: Lodging,
): Map<string, LodgingState> {
  const nightsOf = new Map<string, number[]>();
  for (const [night, stay] of lodging.nights) {
    const list = nightsOf.get(stay.pinId) ?? [];
    list.push(night);
    nightsOf.set(stay.pinId, list);
  }
  const allDecided =
    lodging.nightCount > 0 && lodging.nights.size === lodging.nightCount;
  const states = new Map<string, LodgingState>();
  for (const pin of pins) {
    if (pin.category !== "lodging") {
      continue;
    }
    const nights = nightsOf.get(pin.id);
    states.set(
      pin.id,
      nights
        ? { status: "confirmed", nights: nights.sort((a, b) => a - b) }
        : allDecided
          ? { status: "rejected" }
          : { status: "candidate" },
    );
  }
  return states;
}

/** Day의 시작과 끝 숙소. Day N의 시작은 N-1박째, 끝은 N박째 숙소다. 없으면 null이다 */
export function dayLodging(
  lodging: Lodging,
  day: number,
): { start: string | null; end: string | null } {
  return {
    start: lodging.nights.get(day - 1)?.pinId ?? null,
    end: lodging.nights.get(day)?.pinId ?? null,
  };
}

/** 숙소 확정이나 핀이 바뀌면 부른다. 지우기와 카테고리도 읽는 결과를 바꾸므로 핀은 깊게 본다. 끄는 함수를 돌려준다 */
export function observeLodging(doc: Y.Doc, listener: () => void): () => void {
  const { pins, lodging } = tripMaps(doc);
  const handler = () => listener();
  lodging.observe(handler);
  pins.observeDeep(handler);
  return () => {
    lodging.unobserve(handler);
    pins.unobserveDeep(handler);
  };
}
