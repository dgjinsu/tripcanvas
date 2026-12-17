import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createDroppedPin } from "./pins";
import { confirmPin, moveStop, readRoute } from "./route";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const SETUP = Symbol("setup");
const PINS = ["p1", "p2", "p3", "p4"];

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

/** Day 1에 장소 네 곳이 있는 문서 둘. 동시에 쓴 값은 b가 남는다 */
function twoDevices() {
  const devices = [1, 2].map((clientID) => {
    const doc = new Y.Doc();
    doc.clientID = clientID;
    return doc;
  }) as [Y.Doc, Y.Doc];
  const [a, b] = devices;
  for (const id of PINS) {
    const ctx = { participantId: "u1", origin: SETUP, newId: () => id };
    createDroppedPin(a, { position: { lat: 35, lng: 129 } }, ctx);
    confirmPin(a, id, 1, ctx);
  }
  sync(a, b);
  return { a, b, undoA: createTripUndo(a), undoB: createTripUndo(b) };
}

const list = (doc: Y.Doc, day = 1) => readRoute(doc, 3).days.get(day) ?? [];

describe("동시에 옮긴 동선 항목의 되돌리기", () => {
  it("남은 값을 쓴 사람이 되돌리면 옮기기 전 자리로 간다. 항목이 사라지지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(a, "p2", 1, "p4", null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    expect(list(a, 2)).toEqual(["p2"]);

    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(list(a)).toEqual(PINS);
    expect(list(b)).toEqual(PINS);

    expect(undoB.redo()).toBe(true);
    sync(a, b);
    expect(list(a, 2)).toEqual(["p2"]);
    expect(list(b, 2)).toEqual(["p2"]);
  });

  it("앞서 같은 곳을 여러 번 옮긴 기기에서 되돌려도 사라지지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(b, "p2", 1, null, "p1", undoB.origin);
    moveStop(b, "p2", 1, "p4", null, undoB.origin);
    sync(a, b);
    moveStop(a, "p2", 3, null, null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(list(a)).toEqual(["p1", "p3", "p4", "p2"]);
    expect(list(b)).toEqual(["p1", "p3", "p4", "p2"]);
  });

  it("남이 나중에 옮긴 자리는 덮지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(a, "p2", 1, "p4", null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    moveStop(a, "p2", 3, null, null, undoA.origin);
    sync(a, b);
    expect(undoB.undo()).toBe(false);
    sync(a, b);
    expect(list(a, 3)).toEqual(["p2"]);
    expect(list(b, 3)).toEqual(["p2"]);
  });

  it("둘이 마구 옮기고 되돌리고 다시 해도 항목이 사라지지 않고 두 문서가 같다", () => {
    let state = 7;
    const pick = (count: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * count);
    };
    for (let round = 0; round < 300; round++) {
      const { a, b, undoA, undoB } = twoDevices();
      for (let step = 0; step < 25; step++) {
        const [doc, undo] = pick(2) ? [a, undoA] : [b, undoB];
        const what = pick(6);
        if (what < 3) {
          // 한 곳만 여러 번 옮기는 판도 섞는다.
          const pin = PINS[pick(1 + (round % 4))]!;
          const before = PINS[pick(4)]!;
          const day = 1 + pick(2);
          moveStop(doc, pin, day, before, null, undo.origin);
        } else if (what === 3) {
          undo.undo();
        } else if (what === 4) {
          undo.redo();
        } else {
          sync(a, b);
        }
        expect(tripMaps(doc).stops.size).toBe(4);
      }
      sync(a, b);
      expect(tripMaps(a).stops.size).toBe(4);
      expect(tripMaps(a).stops.toJSON()).toEqual(tripMaps(b).stops.toJSON());
    }
  });
});
