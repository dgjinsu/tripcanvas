import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { restorePin } from "./deletedPins";
import {
  LEG_MINUTES_MAX,
  legTimeKey,
  observeLegTimes,
  parseLegTimeKey,
  readLegTimes,
  setLegTime,
} from "./legTimes";
import { createDroppedPin, deletePin } from "./pins";
import { confirmPin, moveStop, readRoute } from "./route";
import { tripMaps } from "./tripDoc";
import { createTripUndo, type TripUndo } from "./undo";

const DAYS = 2;

/** 실시간 서버에서 온 변경처럼 이 기기의 출처가 아닌 값으로 합친다 */
function sync(a: Y.Doc, b: Y.Doc): void {
  const fromA = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const fromB = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(a, fromB, "remote");
  Y.applyUpdate(b, fromA, "remote");
}

const snapshot = (doc: Y.Doc) => {
  const { pins, stops, legTimes } = tripMaps(doc);
  return {
    pins: pins.toJSON(),
    stops: stops.toJSON(),
    legTimes: legTimes.toJSON(),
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

/** Day 1에 p1, p2, p3이 차례로 있다. 두 기기가 같은 문서로 시작한다 */
function pair(clientIds: readonly [number, number] = [1, 2]) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  [a.clientID, b.clientID] = clientIds;
  for (const [n, id] of ["p1", "p2", "p3"].entries()) {
    createDroppedPin(a, { position: { lat: 35, lng: 129 + n } }, ctx(id, n));
    confirmPin(a, id, 1, ctx(id, n));
  }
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

const timeOf = (doc: Y.Doc, from = "p1", to = "p2") =>
  readLegTimes(doc).get(legTimeKey(from, to)) ?? null;

describe("구간 키", () => {
  it("앞 핀과 뒤 핀을 잇는다. 방향이 다르면 다른 키다", () => {
    expect(legTimeKey("p1", "p2")).toBe("p1>p2");
    expect(legTimeKey("p2", "p1")).not.toBe(legTimeKey("p1", "p2"));
    expect(parseLegTimeKey("p1>p2")).toEqual({ from: "p1", to: "p2" });
  });

  it("꼴이 틀린 키는 읽지 않는다", () => {
    for (const bad of ["p1", "p1>", ">p2", "p1>p1", "p1>p2>p3", ""]) {
      expect(parseLegTimeKey(bad)).toBeNull();
    }
  });
});

describe("구간 시간 쓰기", () => {
  it("쓰고 고치고 지운다. 같은 값이면 쓰지 않는다", () => {
    const { a } = pair();
    const onUpdate = vi.fn();
    a.on("update", onUpdate);
    expect(setLegTime(a, "p1", "p2", { minutes: 20, mode: "taxi" }, "x")).toBe(
      true,
    );
    expect(timeOf(a)).toEqual({ minutes: 20, mode: "taxi" });
    expect(tripMaps(a).legTimes.toJSON()).toEqual({
      "p1>p2": { minutes: 20, mode: "taxi" },
    });
    setLegTime(a, "p1", "p2", { minutes: 20, mode: "taxi" }, "x");
    expect(onUpdate).toHaveBeenCalledTimes(1);
    setLegTime(a, "p1", "p2", { minutes: 0, mode: null }, "x");
    expect(tripMaps(a).legTimes.get("p1>p2")).toEqual({ minutes: 0 });
    expect(timeOf(a)).toEqual({ minutes: 0, mode: null });
    setLegTime(a, "p1", "p2", null, "x");
    expect(tripMaps(a).legTimes.has("p1>p2")).toBe(false);
    setLegTime(a, "p1", "p2", null, "x");
    expect(onUpdate).toHaveBeenCalledTimes(3);
  });

  it("방향이 다른 구간은 따로다", () => {
    const { a } = pair();
    setLegTime(a, "p1", "p2", { minutes: 20, mode: "walk" }, "x");
    expect(timeOf(a, "p2", "p1")).toBeNull();
  });

  it("없는 핀이면 false고, 틀린 값은 쓰기 전에 던진다", () => {
    const { a } = pair();
    const time = { minutes: 10, mode: null };
    expect(setLegTime(a, "p1", "none", time, "x")).toBe(false);
    expect(setLegTime(a, "none", "p1", time, "x")).toBe(false);
    expect(() => setLegTime(a, "p1", "p1", time, "x")).toThrow(RangeError);
    expect(() => setLegTime(a, "", "p1", time, "x")).toThrow(RangeError);
    for (const minutes of [-1, 1.5, LEG_MINUTES_MAX + 1, NaN]) {
      expect(() =>
        setLegTime(a, "p1", "p2", { minutes, mode: null }, "x"),
      ).toThrow(RangeError);
    }
    expect(() =>
      setLegTime(
        a,
        "p1",
        "p2",
        // @ts-expect-error 정해 두지 않은 수단
        { minutes: 10, mode: "boat" },
        "x",
      ),
    ).toThrow(RangeError);
    expect(tripMaps(a).legTimes.size).toBe(0);
  });

  it("틀린 값과 키는 없는 것으로 읽고 지우지 않는다. 모르는 수단은 수단 없이 읽는다", () => {
    const { a } = pair();
    const { legTimes } = tripMaps(a);
    legTimes.set("p1>p2", { minutes: 30, mode: "boat" });
    legTimes.set("p2>p3", { minutes: "30" });
    legTimes.set("p3>p1", 30);
    legTimes.set("p1", { minutes: 30 });
    legTimes.set("p2>p1", { minutes: LEG_MINUTES_MAX + 1 });
    expect([...readLegTimes(a)]).toEqual([
      ["p1>p2", { minutes: 30, mode: null }],
    ]);
    expect(legTimes.size).toBe(5);
  });

  it("모르는 수단이 든 값을 수단 없이 고치면 쓴다", () => {
    const { a } = pair();
    tripMaps(a).legTimes.set("p1>p2", { minutes: 30, mode: "boat" });
    setLegTime(a, "p1", "p2", { minutes: 30, mode: null }, "x");
    expect(tripMaps(a).legTimes.get("p1>p2")).toEqual({ minutes: 30 });
  });

  it("바뀔 때마다 알린다", () => {
    const { a, b } = pair();
    const listener = vi.fn();
    const off = observeLegTimes(a, listener);
    setLegTime(b, "p1", "p2", { minutes: 10, mode: null }, "x");
    sync(a, b);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    setLegTime(a, "p1", "p2", null, "x");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("되돌리기 한 번에 한 번 쓴 것이 돌아간다", () => {
    const { a, undoA } = pair();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: null }, undoA.origin);
    setLegTime(a, "p1", "p2", { minutes: 25, mode: "car" }, undoA.origin);
    undoA.undo();
    expect(timeOf(a)).toEqual({ minutes: 10, mode: null });
    undoA.undo();
    expect(timeOf(a)).toBeNull();
  });
});

describe("핀과 순서가 바뀔 때", () => {
  it("순서가 바뀌어도 값은 두 장소에 남고, 다시 이웃하면 돌아온다", () => {
    const { a } = pair();
    setLegTime(a, "p1", "p2", { minutes: 15, mode: "walk" }, "x");
    // p1, p3, p2
    moveStop(a, "p3", 1, "p1", "p2", "x");
    expect(readRoute(a, DAYS).days.get(1)).toEqual(["p1", "p3", "p2"]);
    expect(timeOf(a)).toEqual({ minutes: 15, mode: "walk" });
    expect(timeOf(a, "p1", "p3")).toBeNull();
    moveStop(a, "p3", 1, "p2", null, "x");
    expect(readRoute(a, DAYS).days.get(1)).toEqual(["p1", "p2", "p3"]);
    expect(timeOf(a)).toEqual({ minutes: 15, mode: "walk" });
  });

  it("핀을 지워도 지우지 않고, 되살리면 그대로다", () => {
    const { a } = pair();
    setLegTime(a, "p1", "p2", { minutes: 15, mode: "walk" }, "x");
    deletePin(a, "p2", { participantId: "u1", origin: "x" });
    expect(tripMaps(a).legTimes.has("p1>p2")).toBe(true);
    // 지운 핀으로는 새로 쓰지 않는다.
    expect(setLegTime(a, "p1", "p2", null, "x")).toBe(false);
    restorePin(a, "p2", { origin: "x", dayCount: DAYS });
    expect(timeOf(a)).toEqual({ minutes: 15, mode: "walk" });
  });
});

// 어느 쪽이 남는지는 clientID가 정한다. 두 순서를 모두 본다.
describe.each([
  [1, 2],
  [2, 1],
] as const)("동시에 고치기 (clientID %i, %i)", (idA, idB) => {
  const start = () => pair([idA, idB]);

  it("같은 구간의 시간과 수단은 한 사람의 값으로 모인다. 섞이지 않는다", () => {
    const { a, b, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 40, mode: "transit" }, "a");
    setLegTime(b, "p1", "p2", { minutes: 15, mode: "taxi" }, "b");
    merge();
    expect([
      { minutes: 40, mode: "transit" },
      { minutes: 15, mode: "taxi" },
    ]).toContainEqual(timeOf(a));
  });

  it("다른 구간은 둘 다 남는다. 처음 쓰는 둘이 겹쳐도 사라지지 않는다", () => {
    const { a, b, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: null }, "a");
    setLegTime(b, "p2", "p3", { minutes: 20, mode: "car" }, "b");
    merge();
    expect(tripMaps(a).legTimes.toJSON()).toEqual({
      "p1>p2": { minutes: 10 },
      "p2>p3": { minutes: 20, mode: "car" },
    });
  });

  it("지우기와 쓰기가 겹치면 쓴 값이 남는다", () => {
    const { a, b, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: null }, "a");
    merge();
    setLegTime(a, "p1", "p2", null, "a");
    setLegTime(b, "p1", "p2", { minutes: 12, mode: "walk" }, "b");
    merge();
    expect(timeOf(a)).toEqual({ minutes: 12, mode: "walk" });
  });

  it("순서를 바꾸는 사람과 시간을 적는 사람의 값이 모두 남는다", () => {
    const { a, b, merge } = start();
    moveStop(a, "p3", 1, "p1", "p2", "a");
    setLegTime(b, "p1", "p2", { minutes: 10, mode: null }, "b");
    merge();
    expect(readRoute(b, DAYS).days.get(1)).toEqual(["p1", "p3", "p2"]);
    expect(timeOf(b)).toEqual({ minutes: 10, mode: null });
    // 이웃이 아니게 된 구간이라 화면은 읽지 않는다. p1 → p3은 아직 비어 있다.
    expect(timeOf(b, "p1", "p3")).toBeNull();
  });

  it("핀을 지우는 동안 적은 시간은 남는다. 지운 핀을 가리켜 읽히지 않는다", () => {
    const { a, b, undoA, merge } = start();
    deletePin(a, "p2", { participantId: "u1", origin: undoA.origin });
    setLegTime(b, "p1", "p2", { minutes: 10, mode: null }, "b");
    merge();
    expect(readRoute(a, DAYS).days.get(1)).toEqual(["p1", "p3"]);
    expect(timeOf(a)).toEqual({ minutes: 10, mode: null });
    undoA.undo();
    merge();
    expect(readRoute(a, DAYS).days.get(1)).toEqual(["p1", "p2", "p3"]);
    expect(timeOf(a)).toEqual({ minutes: 10, mode: null });
  });

  it("되돌리기는 내가 쓴 것만 돌린다. 남이 고친 다른 구간은 그대로다", () => {
    const { a, b, undoA, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: null }, undoA.origin);
    setLegTime(b, "p2", "p3", { minutes: 20, mode: null }, "b");
    merge();
    undoA.undo();
    merge();
    expect(tripMaps(b).legTimes.toJSON()).toEqual({
      "p2>p3": { minutes: 20 },
    });
  });

  it("같은 구간을 동시에 고친 뒤 값이 남은 사람이 되돌리면 고치기 전 값이다(결정 0069)", () => {
    const { a, b, undoA, undoB, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 5, mode: null }, "seed");
    merge();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: null }, undoA.origin);
    setLegTime(b, "p1", "p2", { minutes: 20, mode: null }, undoB.origin);
    merge();
    const kept = timeOf(a);
    const [winner, loser] =
      kept?.minutes === 10 ? [undoA, undoB] : [undoB, undoA];
    // 진 사람의 되돌리기는 남의 값을 바꾸지 않는다.
    loser.undo();
    merge();
    expect(timeOf(a)).toEqual(kept);
    winner.undo();
    merge();
    expect(timeOf(a)).toEqual({ minutes: 5, mode: null });
  });

  it("고친 뒤 남이 지웠으면 내 되돌리기가 고치기 전 값을 다시 쓴다", () => {
    const { a, b, undoA, merge } = start();
    setLegTime(a, "p1", "p2", { minutes: 5, mode: null }, "seed");
    merge();
    setLegTime(a, "p1", "p2", { minutes: 10, mode: "taxi" }, undoA.origin);
    merge();
    setLegTime(b, "p1", "p2", null, "b");
    merge();
    expect(timeOf(a)).toBeNull();
    undoA.undo();
    merge();
    // Yjs가 지우기를 나중에 쓴 값으로 보지 않는다. 준비물의 글과 같다(docs/realtime.md '되돌리기').
    expect(timeOf(a)).toEqual({ minutes: 5, mode: null });
  });

  it("지운 핀을 되살리는 동안 끊긴 사람이 적은 시간도 남는다", () => {
    const { a, b, merge } = start();
    deletePin(a, "p2", { participantId: "u1", origin: "a" });
    expect(restorePin(a, "p2", { origin: "a", dayCount: DAYS }).status).toBe(
      "restored",
    );
    // b는 지우기를 받기 전이다.
    setLegTime(b, "p1", "p2", { minutes: 10, mode: "walk" }, "b");
    merge();
    expect(readRoute(a, DAYS).days.get(1)).toEqual(["p1", "p2", "p3"]);
    expect(timeOf(a)).toEqual({ minutes: 10, mode: "walk" });
  });
});
