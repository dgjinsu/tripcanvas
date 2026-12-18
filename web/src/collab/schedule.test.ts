import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  CLOCK_MAX,
  createDroppedPin,
  deletePin,
  readPin,
  setPinCategory,
  STAY_MAX,
} from "./pins";
import { confirmPin, moveStop, readRoute, unconfirmPin } from "./route";
import {
  observeDayStarts,
  readDayStarts,
  setDayStart,
  setPinArriveAt,
  setPinStay,
} from "./schedule";
import { tripMaps } from "./tripDoc";
import { createTripUndo, type TripUndo } from "./undo";

const DAYS = 3;

/** 실시간 서버에서 온 변경처럼 이 기기의 출처가 아닌 값으로 합친다 */
function sync(a: Y.Doc, b: Y.Doc): void {
  const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(a, fromB, "remote");
  Y.applyUpdate(b, fromA, "remote");
}

const snapshot = (doc: Y.Doc) => {
  const { pins, stops, dayStarts } = tripMaps(doc);
  return {
    pins: pins.toJSON(),
    stops: stops.toJSON(),
    dayStarts: dayStarts.toJSON(),
  };
};

const undos: TripUndo[] = [];
afterEach(() => {
  undos.splice(0).forEach((undo) => undo.destroy());
});

const ctx = (id: string, n = 0) => ({
  participantId: "u1",
  origin: "seed",
  now: () => n,
  newId: () => id,
});

/** Day 1에 p1, p2가 확정돼 있고 Day 1은 09:00에 시작한다. 두 기기가 같은 문서로 시작한다 */
function pair(clientIds: readonly [number, number] = [1, 2]) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  [a.clientID, b.clientID] = clientIds;
  for (const [n, id] of ["p1", "p2"].entries()) {
    createDroppedPin(a, { position: { lat: 35, lng: 129 } }, ctx(id, n));
    confirmPin(a, id, 1, ctx(id, n));
    setPinStay(a, id, 60, "seed");
  }
  setDayStart(a, 1, 540, "seed");
  sync(a, b);
  const undoA = createTripUndo(a);
  const undoB = createTripUndo(b);
  undos.push(undoA, undoB);
  /** 서로 합치고 두 문서가 같은지 본다 */
  const merge = () => {
    sync(a, b);
    expect(snapshot(a)).toEqual(snapshot(b));
  };
  return { a, b, undoA, undoB, merge };
}

const stayOf = (doc: Y.Doc, id = "p1") => readPin(doc, id)?.stayMinutes;
const visitOf = (doc: Y.Doc, id = "p1") => readPin(doc, id)?.arriveAt;

describe("머무는 시간", () => {
  it("쓰고 지운다. 같은 값이면 쓰지 않는다", () => {
    const { a } = pair();
    const onUpdate = vi.fn();
    a.on("update", onUpdate);
    expect(setPinStay(a, "p1", 60, "x")).toBe(true);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(setPinStay(a, "p1", 0, "x")).toBe(true);
    expect(stayOf(a)).toBe(0);
    setPinStay(a, "p1", null, "x");
    expect(stayOf(a)).toBeUndefined();
    expect(tripMaps(a).pins.toJSON().p1).not.toHaveProperty("stayMinutes");
    expect(onUpdate).toHaveBeenCalledTimes(2);
    setPinStay(a, "p1", null, "x");
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it("없는 핀이면 false고, 틀린 값은 쓰기 전에 던진다", () => {
    const { a } = pair();
    expect(setPinStay(a, "none", 30, "x")).toBe(false);
    for (const bad of [-1, 1.5, STAY_MAX + 1, NaN]) {
      expect(() => setPinStay(a, "p1", bad, "x")).toThrow(RangeError);
    }
    expect(stayOf(a)).toBe(60);
  });

  it("틀린 값은 없는 것으로 읽고 지우지 않는다", () => {
    const { a } = pair();
    const pin = tripMaps(a).pins.get("p1") as Y.Map<unknown>;
    for (const bad of ["60", -5, 1.5, STAY_MAX + 1, null, {}]) {
      pin.set("stayMinutes", bad);
      expect(stayOf(a)).toBeUndefined();
    }
    expect(pin.has("stayMinutes")).toBe(true);
  });

  it("숙소로 바꿨다 돌려도 남는다", () => {
    const { a } = pair();
    setPinCategory(a, "p1", "lodging", "x");
    setPinCategory(a, "p1", "food", "x");
    expect(stayOf(a)).toBe(60);
  });
});

describe("방문 시각", () => {
  it("쓰고 지운다. 같은 값이면 쓰지 않는다", () => {
    const { a } = pair();
    const onUpdate = vi.fn();
    a.on("update", onUpdate);
    expect(setPinArriveAt(a, "p1", 0, "x")).toBe(true);
    expect(visitOf(a)).toBe(0);
    setPinArriveAt(a, "p1", 0, "x");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    setPinArriveAt(a, "p1", null, "x");
    expect(tripMaps(a).pins.toJSON().p1).not.toHaveProperty("arriveAt");
    setPinArriveAt(a, "p1", null, "x");
    expect(onUpdate).toHaveBeenCalledTimes(2);
    expect(stayOf(a)).toBe(60);
  });

  it("없는 핀이면 false고, 틀린 값은 쓰기 전에 던진다", () => {
    const { a } = pair();
    expect(setPinArriveAt(a, "none", 600, "x")).toBe(false);
    for (const bad of [-1, 1.5, CLOCK_MAX + 1, NaN]) {
      expect(() => setPinArriveAt(a, "p1", bad, "x")).toThrow(RangeError);
    }
    expect(visitOf(a)).toBeUndefined();
  });

  it("틀린 값은 없는 것으로 읽고 지우지 않는다", () => {
    const { a } = pair();
    const pin = tripMaps(a).pins.get("p1") as Y.Map<unknown>;
    for (const bad of ["18:00", -5, 1.5, CLOCK_MAX + 1, null, {}]) {
      pin.set("arriveAt", bad);
      expect(visitOf(a)).toBeUndefined();
    }
    expect(pin.has("arriveAt")).toBe(true);
  });
});

describe("시작 시각", () => {
  it("Day마다 쓰고 지운다. 같은 값이면 쓰지 않는다", () => {
    const { a } = pair();
    setDayStart(a, 2, 600, "x");
    expect([...readDayStarts(a, DAYS)]).toEqual([
      [1, 540],
      [2, 600],
    ]);
    const onUpdate = vi.fn();
    a.on("update", onUpdate);
    setDayStart(a, 2, 600, "x");
    setDayStart(a, 3, null, "x");
    expect(onUpdate).not.toHaveBeenCalled();
    setDayStart(a, 2, null, "x");
    expect(tripMaps(a).dayStarts.has("2")).toBe(false);
  });

  it("틀린 Day와 시각은 던진다", () => {
    const { a } = pair();
    for (const day of [0, -1, 1.5, NaN]) {
      expect(() => setDayStart(a, day, 600, "x")).toThrow(RangeError);
    }
    for (const at of [-1, 0.5, CLOCK_MAX + 1]) {
      expect(() => setDayStart(a, 1, at, "x")).toThrow(RangeError);
    }
  });

  it("기간 밖 Day와 틀린 값은 읽지 않고, 기간을 늘리면 돌아온다", () => {
    const { a } = pair();
    setDayStart(a, 3, 480, "x");
    const { dayStarts } = tripMaps(a);
    dayStarts.set("01", 1);
    dayStarts.set("x", 1);
    dayStarts.set("2", "600");
    expect([...readDayStarts(a, 2).keys()]).toEqual([1]);
    expect(readDayStarts(a, 3).get(3)).toBe(480);
    expect(dayStarts.size).toBe(5);
  });

  it("바뀔 때마다 알린다", () => {
    const { a, b } = pair();
    const listener = vi.fn();
    const off = observeDayStarts(a, listener);
    setDayStart(b, 1, 600, "x");
    sync(a, b);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    setDayStart(a, 1, 660, "x");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

// 어느 쪽이 남는지는 clientID가 정한다. 두 순서를 모두 본다.
describe.each([
  [1, 2],
  [2, 1],
] as const)("동시에 고치기 (clientID %i, %i)", (idA, idB) => {
  const start = () => pair([idA, idB]);

  it("순서를 옮기는 사람과 시간을 고치는 사람의 값이 모두 남는다", () => {
    const { a, b, merge } = start();
    moveStop(a, "p1", 2, null, null, "a");
    setPinStay(b, "p1", 90, "b");
    setDayStart(b, 2, 600, "b");
    merge();
    expect(readRoute(a, DAYS).dayOf.get("p1")).toBe(2);
    expect(stayOf(a)).toBe(90);
    expect(readDayStarts(a, DAYS).get(2)).toBe(600);
  });

  it("방문 시각은 순서, 머무는 시간과 따로 남는다", () => {
    const { a, b, merge } = start();
    moveStop(a, "p1", 2, null, null, "a");
    setPinStay(a, "p1", 90, "a");
    setPinArriveAt(b, "p1", 1080, "b");
    merge();
    expect(readRoute(a, DAYS).dayOf.get("p1")).toBe(2);
    expect([stayOf(a), visitOf(a)]).toEqual([90, 1080]);
  });

  it("같은 장소의 방문 시각은 한 값으로 모이고, 지우기와 겹치면 쓴 값이 남는다", () => {
    const { a, b, merge } = start();
    setPinArriveAt(a, "p1", 1080, "a");
    setPinArriveAt(b, "p1", 1140, "b");
    merge();
    expect([1080, 1140]).toContain(visitOf(a));
    setPinArriveAt(a, "p1", null, "a");
    setPinArriveAt(b, "p1", 720, "b");
    merge();
    expect(visitOf(a)).toBe(720);
  });

  it("확정을 되돌리는 동안 적은 방문 시각은 핀에 남는다", () => {
    const { a, b, merge } = start();
    unconfirmPin(a, "p1", "a");
    setPinArriveAt(b, "p1", 1080, "b");
    merge();
    expect(readRoute(a, DAYS).dayOf.has("p1")).toBe(false);
    confirmPin(a, "p1", 3, ctx("p1"));
    expect(visitOf(a)).toBe(1080);
  });

  it("핀을 지우는 동안 적은 방문 시각은 사라지고, 되돌린 핀에는 없다", () => {
    const { a, b, undoA, merge } = start();
    deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
    setPinArriveAt(b, "p1", 1080, "b");
    merge();
    expect(readPin(a, "p1")).toBeNull();
    undoA.undo();
    merge();
    expect(readPin(b, "p1")).not.toBeNull();
    expect(visitOf(b)).toBeUndefined();
  });

  it("시간 필드를 모르는 옛 화면이 순서를 옮겨도 시간이 남는다", () => {
    const { a, b, merge } = start();
    b.transact(() => b.getMap("stops").set("p1", { day: 2, order: "a0" }));
    setPinStay(a, "p1", 90, "a");
    merge();
    expect(stayOf(b)).toBe(90);
    expect(tripMaps(b).dayStarts.toJSON()).toEqual({ "1": 540 });
  });

  it("같은 장소의 시간과 같은 Day의 시작은 한 값으로 모인다", () => {
    const { a, b, merge } = start();
    setPinStay(a, "p1", 90, "a");
    setPinStay(b, "p1", 120, "b");
    setDayStart(a, 1, 600, "a");
    setDayStart(b, 1, 660, "b");
    merge();
    expect([90, 120]).toContain(stayOf(a));
    expect([600, 660]).toContain(readDayStarts(a, DAYS).get(1));
  });

  it("지우기와 쓰기가 겹치면 쓴 값이 남는다", () => {
    const { a, b, merge } = start();
    setPinStay(a, "p1", null, "a");
    setPinStay(b, "p1", 90, "b");
    setDayStart(a, 1, null, "a");
    setDayStart(b, 1, 600, "b");
    merge();
    expect(stayOf(a)).toBe(90);
    expect(readDayStarts(a, DAYS).get(1)).toBe(600);
  });

  it("둘이 처음으로 시작 시각을 적어도 다른 Day의 값이 사라지지 않는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    [a.clientID, b.clientID] = [idA, idB];
    setDayStart(a, 1, 540, "a");
    setDayStart(b, 2, 600, "b");
    sync(a, b);
    expect(tripMaps(a).dayStarts.toJSON()).toEqual({ "1": 540, "2": 600 });
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("확정을 되돌리는 동안 고친 시간은 핀에 남고, 다시 확정하면 나온다", () => {
    const { a, b, merge } = start();
    unconfirmPin(a, "p1", "a");
    setPinStay(b, "p1", 90, "b");
    merge();
    expect(readRoute(a, DAYS).dayOf.has("p1")).toBe(false);
    confirmPin(a, "p1", 3, ctx("p1"));
    expect(stayOf(a)).toBe(90);
  });

  it("핀을 지우는 동안 고친 시간은 사라지고, 되돌린 핀은 지우기 전 시간이다", () => {
    const { a, b, undoA, merge } = start();
    deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
    setPinStay(b, "p1", 90, "b");
    merge();
    expect(readPin(a, "p1")).toBeNull();
    expect(undoA.undo()).toBe(true);
    merge();
    expect(readPin(b, "p1")).not.toBeNull();
    expect(stayOf(b)).toBe(60);
    expect(readRoute(b, DAYS).dayOf.get("p1")).toBe(1);
  });

  it("혼자 지운 핀을 되돌리면 시간도 돌아온다", () => {
    const { a, undoA, merge } = start();
    deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
    merge();
    undoA.undo();
    merge();
    expect(stayOf(a)).toBe(60);
  });
});

describe("되돌리기", () => {
  it("시간과 시작 시각을 한 단계씩 되돌리고 다시 한다", () => {
    const { a, undoA } = pair();
    setPinStay(a, "p1", 90, undoA.origin);
    setDayStart(a, 1, 600, undoA.origin);
    setDayStart(a, 2, 480, undoA.origin);
    undoA.undo();
    expect([...readDayStarts(a, DAYS)]).toEqual([[1, 600]]);
    undoA.undo();
    expect([...readDayStarts(a, DAYS)]).toEqual([[1, 540]]);
    expect(stayOf(a)).toBe(90);
    undoA.undo();
    expect(stayOf(a)).toBe(60);
    undoA.redo();
    undoA.redo();
    expect(stayOf(a)).toBe(90);
    expect(readDayStarts(a, DAYS).get(1)).toBe(600);
  });

  it("방문 시각은 한 단계씩 되돌리고, 남이 더 나중에 고친 값은 덮지 않는다", () => {
    const { a, b, undoA, merge } = pair();
    setPinArriveAt(a, "p1", 1080, undoA.origin);
    setPinArriveAt(a, "p1", 1140, undoA.origin);
    undoA.undo();
    expect(visitOf(a)).toBe(1080);
    undoA.undo();
    expect(visitOf(a)).toBeUndefined();
    undoA.redo();
    merge();
    setPinArriveAt(b, "p1", 720, "b");
    merge();
    expect(undoA.undo()).toBe(false);
    expect(visitOf(a)).toBe(720);
  });

  it("지운 시작 시각을 되돌린다", () => {
    const { a, undoA } = pair();
    setDayStart(a, 1, null, undoA.origin);
    expect(undoA.undo()).toBe(true);
    expect(readDayStarts(a, DAYS).get(1)).toBe(540);
  });

  it("남이 더 나중에 고친 값은 덮지 않는다", () => {
    const { a, b, undoA, merge } = pair();
    setPinStay(a, "p1", 90, undoA.origin);
    setDayStart(a, 1, 600, undoA.origin);
    merge();
    setPinStay(b, "p1", 120, "b");
    setDayStart(b, 1, 660, "b");
    merge();
    expect(undoA.undo()).toBe(false);
    expect(undoA.undo()).toBe(false);
    expect(stayOf(a)).toBe(120);
    expect(readDayStarts(a, DAYS).get(1)).toBe(660);
  });
});
