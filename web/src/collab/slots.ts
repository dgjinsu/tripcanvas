import * as Y from "yjs";
import {
  PIN_TEXT_MAX,
  pinMapOf,
  readPin,
  readPins,
  type Category,
  type Pin,
  type PinWriteContext,
} from "./pins";
import { setPinDay } from "./route";
import { slotPickPrefix, tripMaps, type WriteOrigin } from "./tripDoc";

// 투표로 정할 자리는 결정 0062를 따른다.
//
// - 자리는 `slot: true`인 핀이다. 이름이 제목이다. 순서, 방문 시각, 머무는 시간, 메모, 댓글은 핀의 것을 그대로 쓴다.
// - 자리는 늘 확정이고 위치가 없다. 둘 다 저장하지 않고 읽을 때 정한다(pins.ts의 toPin).
// - 후보는 `slotPicks`에 `{자리 id}:{핀 id}`를 키로 쓴다. 한 장소가 여러 자리의 후보일 수 있다.
// - 투표는 장소 핀의 표를 그대로 쓴다. 자리마다 따로 세지 않는다.
// - 정한 장소는 자리 핀의 `choice`에 `{ pinId, by, at }` 한 값으로만 쓴다. 장소 핀에는 쓰지 않는다.

/** 자리의 후보나 정한 장소가 될 수 있는 핀. 숙소는 밤마다 `lodging`으로 정하고, 자리는 자리의 후보가 될 수 없다 */
export function canFillSlot(pin: Pin): boolean {
  return pin.slot === undefined && pin.category !== "lodging";
}

function slotPickKey(slotId: string, pinId: string): string {
  return `${slotPickPrefix(slotId)}${pinId}`;
}

/** 자리 id → 후보 핀 id. 먼저 넣은 것부터다. 핀이 살아 있는지는 보지 않는다 */
function readSlotPicks(doc: Y.Doc): Map<string, string[]> {
  const found: { slotId: string; pinId: string; at: number }[] = [];
  tripMaps(doc).slotPicks.forEach((value, key) => {
    const [slotId, pinId, ...rest] = key.split(":");
    if (!slotId || !pinId || rest.length > 0) {
      return;
    }
    const at = typeof value === "number" && Number.isFinite(value) ? value : 0;
    found.push({ slotId, pinId, at });
  });
  found.sort((a, b) => a.at - b.at || (a.pinId < b.pinId ? -1 : 1));
  const bySlot = new Map<string, string[]>();
  for (const { slotId, pinId } of found) {
    bySlot.set(slotId, [...(bySlot.get(slotId) ?? []), pinId]);
  }
  return bySlot;
}

/**
 * 화면이 보는 핀. 자리에 후보와 정한 장소를 채운다.
 *
 * - 정한 자리는 그 장소의 이름, 위치, 카테고리로 보인다. id, 메모, 시각, 확정은 자리의 것이다.
 *   그래서 동선, 지도, 거리, 시간표가 자리를 보통 장소처럼 다룬다.
 * - 정한 장소 핀에는 `takenBy`에 자리 id를 적는다.
 * - 지워진 핀, 숙소, 다른 자리를 가리키는 후보와 정한 장소는 없는 것으로 본다.
 */
export function readTripPins(doc: Y.Doc): Pin[] {
  const pins = readPins(doc);
  if (!pins.some((pin) => pin.slot)) {
    return pins;
  }
  const fillable = new Map(
    pins.filter(canFillSlot).map((pin) => [pin.id, pin]),
  );
  const picks = readSlotPicks(doc);
  const takenBy = new Map<string, string>();
  const filled = pins.map((pin): Pin => {
    if (!pin.slot) {
      return pin;
    }
    const place = fillable.get(pin.slot.choice?.pinId ?? "");
    const ids = (picks.get(pin.id) ?? []).filter((id) => fillable.has(id));
    if (!place) {
      return { ...pin, slot: { ...pin.slot, choice: null, picks: ids } };
    }
    if (!takenBy.has(place.id)) {
      takenBy.set(place.id, pin.id);
    }
    // 그사이 남이 후보에서 뺐어도 정한 것이 이긴다.
    const slot = {
      ...pin.slot,
      picks: ids.includes(place.id) ? ids : [...ids, place.id],
    };
    const shown: Pin = {
      ...place,
      id: pin.id,
      createdBy: pin.createdBy,
      createdAt: pin.createdAt,
      slot,
    };
    for (const field of ["memo", "arriveAt", "stayMinutes", "confirmed"]) {
      copyField(shown, pin, field as SlotField);
    }
    return shown;
  });
  return filled.map((pin) => {
    const slotId = takenBy.get(pin.id);
    return slotId === undefined ? pin : { ...pin, takenBy: slotId };
  });
}

type SlotField = "memo" | "arriveAt" | "stayMinutes" | "confirmed";

/** 자리의 값을 쓴다. 자리에 없으면 장소의 값도 지운다 */
function copyField<K extends SlotField>(to: Pin, from: Pin, field: K): void {
  if (from[field] === undefined) {
    delete to[field];
  } else {
    to[field] = from[field];
  }
}

/** 핀이나 자리의 후보가 바뀌면 부른다. 끄는 함수를 돌려준다 */
export function observeTripPins(doc: Y.Doc, listener: () => void): () => void {
  const { pins, slotPicks } = tripMaps(doc);
  const handler = () => listener();
  pins.observeDeep(handler);
  slotPicks.observe(handler);
  return () => {
    pins.unobserveDeep(handler);
    slotPicks.unobserve(handler);
  };
}

/** 그 Day 맨 뒤에 자리를 만들고 새 핀 id를 돌려준다. 제목이 비었거나 너무 길면 RangeError다 */
export function createSlot(
  doc: Y.Doc,
  input: { title: string; day: number; category?: Category },
  ctx: PinWriteContext,
): string {
  const title = input.title.trim();
  if (title === "" || title.length > PIN_TEXT_MAX) {
    throw new RangeError(`title: 1~${PIN_TEXT_MAX}자여야 한다`);
  }
  if (!Number.isInteger(input.day) || input.day < 1) {
    throw new RangeError("day: 1 이상의 정수여야 한다");
  }
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  const { pins } = tripMaps(doc);
  const id = ctx.newId ? ctx.newId() : crypto.randomUUID();
  if (pins.has(id)) {
    throw new Error(`이미 있는 핀 id다 (${id})`);
  }
  doc.transact(() => {
    pins.set(
      id,
      new Y.Map<unknown>([
        ["slot", true],
        ["name", title],
        ["category", input.category ?? "other"],
        ["createdBy", ctx.participantId],
        ["createdAt", ctx.now ? ctx.now() : Date.now()],
      ]),
    );
    setPinDay(doc, id, input.day, ctx.origin);
  }, ctx.origin);
  return id;
}

/**
 * 장소를 자리의 후보로 넣거나 뺀다. 자리가 아니거나 후보가 될 수 없는 핀이면 false다.
 * 이미 그 상태면 아무것도 쓰지 않는다.
 */
export function setSlotPick(
  doc: Y.Doc,
  slotId: string,
  pinId: string,
  on: boolean,
  origin: WriteOrigin,
  now: () => number = Date.now,
): boolean {
  const pin = readPin(doc, pinId);
  if (!readPin(doc, slotId)?.slot || pin === null || !canFillSlot(pin)) {
    return false;
  }
  const { slotPicks } = tripMaps(doc);
  const key = slotPickKey(slotId, pinId);
  if (slotPicks.has(key) !== on) {
    doc.transact(() => {
      if (on) {
        slotPicks.set(key, now());
      } else {
        slotPicks.delete(key);
      }
    }, origin);
  }
  return true;
}

/** 자리를 이 장소로 정한다. 이미 다른 장소로 정했으면 바뀐다. 자리나 장소가 없으면 false다 */
export function chooseForSlot(
  doc: Y.Doc,
  slotId: string,
  pinId: string,
  ctx: { participantId: string; origin: WriteOrigin; now?: () => number },
): boolean {
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  const pin = readPin(doc, pinId);
  const map = pinMapOf(doc, slotId);
  if (
    map === null ||
    !readPin(doc, slotId)?.slot ||
    pin === null ||
    !canFillSlot(pin)
  ) {
    return false;
  }
  const at = ctx.now ? ctx.now() : Date.now();
  doc.transact(
    () => map.set("choice", { pinId, by: ctx.participantId, at }),
    ctx.origin,
  );
  return true;
}

/**
 * 정한 것을 되돌린다. 화면이 본 `pinId`로 정해져 있을 때만 지운다.
 * 그사이 남이 다른 장소로 바꿨으면 그 결정을 지우지 않고 false를 돌려준다.
 */
export function clearSlotChoice(
  doc: Y.Doc,
  slotId: string,
  pinId: string,
  origin: WriteOrigin,
): boolean {
  const map = pinMapOf(doc, slotId);
  if (map === null || readPin(doc, slotId)?.slot?.choice?.pinId !== pinId) {
    return false;
  }
  doc.transact(() => map.delete("choice"), origin);
  return true;
}
