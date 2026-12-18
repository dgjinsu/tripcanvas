import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { confirmLodging } from "./lodging";
import {
  createDroppedPin,
  deletePin,
  movePin,
  renamePin,
  setPinCategory,
} from "./pins";
import { confirmPin, moveStop, readRoute, setPinDay } from "./route";
import { setDayStart, setPinArriveAt, setPinStay } from "./schedule";
import { chooseForSlot, createSlot } from "./slots";
import { readDayBasis, reorderDay, risingRun } from "./tidy";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const ORIGIN = Symbol("test");
const DAYS = 3;
const ctx = (participantId = "u1") => ({ participantId, origin: ORIGIN });

function addPin(doc: Y.Doc, id: string, day: number | null = 1) {
  createDroppedPin(
    doc,
    { position: { lat: 35, lng: 129 } },
    { ...ctx(), newId: () => id },
  );
  if (day !== null) {
    confirmPin(doc, id, day, ctx());
  }
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

/** Day 1에 p1~p5가 있는 같은 문서 둘. 동시에 쓴 값은 clientID가 큰 쪽이 남는다 */
function twoDocs(ids = [1, 2]): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = ids[0]!;
  b.clientID = ids[1]!;
  for (const id of ["p1", "p2", "p3", "p4", "p5"]) {
    addPin(a, id);
  }
  sync(a, b);
  return [a, b];
}

const stopsOf = (doc: Y.Doc) => tripMaps(doc).stops.toJSON();
const dayList = (doc: Y.Doc, day = 1) =>
  readRoute(doc, DAYS).days.get(day) ?? [];
const basisOf = (doc: Y.Doc) => readDayBasis(doc, 1, DAYS);
const reorder = (
  doc: Y.Doc,
  next: string[],
  basis = basisOf(doc),
  origin: symbol = ORIGIN,
) => reorderDay(doc, { day: 1, dayCount: DAYS, basis, next }, origin);

/** 합친 뒤 두 문서가 같고, 어떤 장소도 빠지거나 겹치지 않았다 */
function expectMerged(a: Y.Doc, b: Y.Doc, ids: string[]) {
  expect(stopsOf(a)).toEqual(stopsOf(b));
  expect(dayList(a)).toEqual(dayList(b));
  expect([...dayList(a)].sort()).toEqual(ids);
}
const ALL = ["p1", "p2", "p3", "p4", "p5"];

describe("risingRun", () => {
  it("커지는 가장 긴 줄기를 고른다. 같은 값은 하나만 남긴다", () => {
    expect(risingRun([])).toEqual([]);
    expect(risingRun([0, 3, 1, 2, 4])).toEqual([0, 2, 3, 4]);
    expect(risingRun([2, 1, 0])).toEqual([0]);
    expect(risingRun(["a1", "a1", "a2"])).toEqual([0, 2]);
  });
});

describe("한 Day의 순서를 한 번에 바꾸기", () => {
  it("한 트랜잭션에서 옮기는 항목의 키만 쓰고, 되돌리기 한 번에 모두 돌아온다", () => {
    const [doc] = twoDocs();
    const undo = createTripUndo(doc);
    const before = stopsOf(doc);
    const transactions = vi.fn();
    doc.on("afterTransaction", transactions);
    const written: string[] = [];
    tripMaps(doc).stops.observe((event) => written.push(...event.keys.keys()));

    const next = ["p1", "p4", "p2", "p3", "p5"];
    expect(reorder(doc, next, basisOf(doc), undo.origin)).toBe(true);

    expect(dayList(doc)).toEqual(next);
    expect(transactions).toHaveBeenCalledTimes(1);
    // 나머지는 서로의 앞뒤가 그대로다.
    expect(written).toEqual(["p4"]);

    expect(undo.undo()).toBe(true);
    expect(stopsOf(doc)).toEqual(before);
    expect(undo.canUndo()).toBe(false);
    undo.redo();
    expect(dayList(doc)).toEqual(next);
  });

  it("맨 앞, 맨 뒤, 완전히 뒤집은 순서도 쓴다", () => {
    for (const next of [
      ["p5", "p1", "p2", "p3", "p4"],
      ["p2", "p3", "p4", "p5", "p1"],
      ["p5", "p4", "p3", "p2", "p1"],
      ALL,
    ]) {
      const [doc] = twoDocs();
      expect(reorder(doc, next)).toBe(true);
      expect(dayList(doc)).toEqual(next);
    }
  });

  it("키가 같은 항목이 있어도 제안한 순서가 된다", () => {
    const [doc] = twoDocs();
    const { stops } = tripMaps(doc);
    const order = (stops.get("p2") as { order: string }).order;
    stops.set("p3", { day: 1, order });
    stops.set("p4", { day: 1, order });
    expect(dayList(doc)).toEqual(ALL);
    const next = ["p1", "p3", "p5", "p2", "p4"];
    expect(reorder(doc, next)).toBe(true);
    expect(dayList(doc)).toEqual(next);
  });

  it("다른 Day와 동선에 나오지 않는 항목은 건드리지 않는다", () => {
    const [doc] = twoDocs();
    addPin(doc, "q1", 2);
    addPin(doc, "c1", null);
    tripMaps(doc).stops.set("c1", { day: 1, order: "a1" });
    const before = stopsOf(doc);
    reorder(doc, ["p5", "p4", "p3", "p2", "p1"]);
    const after = stopsOf(doc);
    expect([after.q1, after.c1]).toEqual([before.q1, before.c1]);
  });

  it("그 Day의 장소를 한 번씩 담지 않은 순서는 던진다", () => {
    const [doc] = twoDocs();
    const before = stopsOf(doc);
    for (const next of [
      ["p1", "p2"],
      ["p1", "p1", "p2", "p3", "p4"],
      ["p1", "p2", "p3", "p4", "x"],
    ]) {
      expect(() => reorder(doc, next)).toThrow(RangeError);
    }
    expect(stopsOf(doc)).toEqual(before);
  });
});

describe("낡은 제안", () => {
  const next = ["p1", "p3", "p2", "p4", "p5"];

  it.each<[string, (doc: Y.Doc) => unknown]>([
    ["순서", (doc) => moveStop(doc, "p5", 1, null, "p1", ORIGIN)],
    ["장소 빼기", (doc) => setPinDay(doc, "p5", 2, ORIGIN)],
    [
      "장소 지우기",
      (doc) => deletePin(doc, "p5", { participantId: "u1", origin: ORIGIN }),
    ],
    ["장소 넣기", (doc) => addPin(doc, "p6")],
    ["위치", (doc) => movePin(doc, "p2", { lat: 36, lng: 129 }, ORIGIN)],
    ["방문 시각", (doc) => setPinArriveAt(doc, "p2", 600, ORIGIN)],
    ["머무는 시간", (doc) => setPinStay(doc, "p2", 60, ORIGIN)],
    ["시작 시각", (doc) => setDayStart(doc, 1, 600, ORIGIN)],
    [
      "숙소",
      (doc) => {
        addPin(doc, "stay", null);
        setPinCategory(doc, "stay", "lodging", ORIGIN);
        confirmLodging(doc, "stay", [1], ctx());
      },
    ],
  ])("제안을 보는 사이 남이 %s을(를) 바꿨으면 쓰지 않는다", (_, change) => {
    const [a, b] = twoDocs();
    const basis = basisOf(a);
    change(b);
    sync(a, b);
    const before = stopsOf(a);
    expect(reorder(a, next, basis)).toBe(false);
    expect(stopsOf(a)).toEqual(before);
  });

  it("자리에 정한 장소가 바뀌어도 쓰지 않는다", () => {
    const [doc] = twoDocs();
    addPin(doc, "c1", null);
    const slot = createSlot(doc, { title: "점심", day: 1 }, ctx());
    const basis = basisOf(doc);
    chooseForSlot(doc, slot, "c1", ctx());
    expect(reorder(doc, [slot, ...ALL], basis)).toBe(false);
  });

  it("이름이나 다른 Day를 고친 것은 상관없다", () => {
    const [a, b] = twoDocs();
    const basis = basisOf(a);
    renamePin(b, "p2", "새 이름", ORIGIN);
    addPin(b, "q1", 2);
    setDayStart(b, 2, 600, ORIGIN);
    sync(a, b);
    expect(reorder(a, next, basis)).toBe(true);
    expect(dayList(a)).toEqual(next);
  });
});

describe.each([
  { name: "내 값이 남을 때", ids: [2, 1] },
  { name: "남의 값이 남을 때", ids: [1, 2] },
])("동시에 정리하기: $name", ({ ids }) => {
  const next = ["p1", "p4", "p2", "p5", "p3"];

  it("두 사람이 같은 제안을 동시에 눌러도 제안한 순서가 된다", () => {
    const [a, b] = twoDocs(ids);
    const undos = [createTripUndo(a), createTripUndo(b)] as const;
    const before = dayList(a);
    reorder(a, next, basisOf(a), undos[0].origin);
    reorder(b, next, basisOf(b), undos[1].origin);
    sync(a, b);
    expectMerged(a, b, ALL);
    expect(dayList(a)).toEqual(next);

    // 값이 남은 쪽의 되돌리기 한 번에 모두 돌아온다. 반만 돌아오지 않는다.
    const undone = undos.map((undo) => undo.undo());
    sync(a, b);
    expect(undone.filter(Boolean)).toHaveLength(1);
    expectMerged(a, b, ALL);
    expect(dayList(a)).toEqual(before);
  });

  it("합친 뒤에 되돌려도, 어느 쪽이 먼저 되돌려도 장소가 사라지지 않는다", () => {
    for (const first of [0, 1]) {
      const [a, b] = twoDocs(ids);
      const docs = [a, b];
      const undos = docs.map(createTripUndo);
      const before = stopsOf(a);
      docs.forEach((doc, i) =>
        reorder(doc, next, basisOf(doc), undos[i]!.origin),
      );
      sync(a, b);
      undos[first]!.undo();
      sync(a, b);
      expectMerged(a, b, ALL);
      undos[1 - first]!.undo();
      sync(a, b);
      expect(stopsOf(a)).toEqual(before);
      expectMerged(a, b, ALL);
    }
  });

  it("정리한 뒤 그중 하나를 또 옮겼으면 두 단계를 차례로 되돌리고 다시 한다", () => {
    const [a, b] = twoDocs(ids);
    const undo = createTripUndo(a);
    const before = stopsOf(a);
    const writes = () => {
      reorder(a, next, basisOf(a), undo.origin);
      moveStop(a, "p2", 1, null, "p1", undo.origin);
    };
    // 남도 같은 때 같은 항목을 두 번 쓴다.
    reorder(b, next);
    moveStop(b, "p2", 1, "p3", null, ORIGIN);
    writes();
    sync(a, b);
    const merged = stopsOf(a);
    undo.undo();
    undo.undo();
    sync(a, b);
    expectMerged(a, b, ALL);
    if (ids[0]! > ids[1]!) {
      expect(stopsOf(a)).toEqual(before);
    }
    undo.redo();
    undo.redo();
    sync(a, b);
    expectMerged(a, b, ALL);
    expect(stopsOf(a)).toEqual(merged);
  });

  it("서로 다른 순서로 동시에 바꿔도 빠지거나 겹치는 장소가 없다", () => {
    const [a, b] = twoDocs(ids);
    reorder(a, next);
    reorder(b, ["p5", "p4", "p3", "p2", "p1"]);
    sync(a, b);
    expectMerged(a, b, ALL);
  });

  it("정리하는 동안 남이 그대로 둔 곳을 옮기면 옮긴 자리가 남는다", () => {
    const [a, b] = twoDocs(ids);
    reorder(a, next);
    moveStop(b, "p1", 1, "p5", null, ORIGIN);
    sync(a, b);
    expectMerged(a, b, ALL);
    // p1은 남이 놓은 p5 뒤로 간다. 나머지는 제안한 순서다.
    expect(dayList(a).indexOf("p1")).toBeGreaterThan(dayList(a).indexOf("p5"));
    expect(dayList(a).filter((id) => id !== "p1")).toEqual([
      "p4",
      "p2",
      "p5",
      "p3",
    ]);
  });

  it("정리가 옮긴 곳을 남이 동시에 옮기면 한 자리에만 있고 두 문서가 같다", () => {
    const [a, b] = twoDocs(ids);
    reorder(a, next);
    moveStop(b, "p4", 1, null, "p1", ORIGIN);
    sync(a, b);
    expectMerged(a, b, ALL);
    expect(dayList(a).filter((id) => id !== "p4")).toEqual([
      "p1",
      "p2",
      "p5",
      "p3",
    ]);
  });

  it("정리하는 동안 남이 넣은 곳은 남고, 뺀 곳과 지운 곳은 되살아나지 않는다", () => {
    const [a, b] = twoDocs(ids);
    reorder(a, next);
    addPin(b, "p6");
    setPinDay(b, "p5", 2, ORIGIN);
    deletePin(b, "p2", { participantId: "u1", origin: ORIGIN });
    sync(a, b);
    expectMerged(a, b, ["p1", "p3", "p4", "p6"]);
    expect(dayList(a, 2)).toEqual(["p5"]);
  });

  it("정리가 옮기는 곳을 남이 동시에 다른 Day로 보내면 한쪽에만 있다", () => {
    const [a, b] = twoDocs(ids);
    reorder(a, next);
    setPinDay(b, "p3", 2, ORIGIN);
    sync(a, b);
    const mine = ids[0]! > ids[1]!;
    expectMerged(a, b, mine ? ALL : ["p1", "p2", "p4", "p5"]);
    expect(dayList(a, 2)).toEqual(mine ? [] : ["p3"]);
  });

  it("되돌리기는 그사이 남이 옮긴 곳을 덮지 않는다", () => {
    const [a, b] = twoDocs(ids);
    const undo = createTripUndo(a);
    reorder(a, next, basisOf(a), undo.origin);
    sync(a, b);
    moveStop(b, "p4", 1, "p3", null, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expectMerged(a, b, ALL);
    expect(dayList(a).indexOf("p4")).toBeGreaterThan(dayList(a).indexOf("p3"));
    expect(dayList(a).filter((id) => id !== "p4")).toEqual([
      "p1",
      "p2",
      "p3",
      "p5",
    ]);
  });
});
