import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  BUDGET_MAX,
  observeBudget,
  readBudget,
  setBudget,
  type Budget,
} from "./budget";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const ORIGIN = Symbol("test");

function sync(...docs: Y.Doc[]): void {
  for (const from of docs) {
    for (const to of docs) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
}

const trip: Budget = { amount: 1_200_000, per: "trip" };
const person: Budget = { amount: 300_000, per: "person" };

/** 같은 문서 둘. 같은 키에 동시에 쓰면 clientID가 큰 쪽이 남는다 */
function twoDocs(aWins: boolean, start: Budget | null = null) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  if (start !== null) {
    setBudget(a, start, ORIGIN);
  }
  sync(a, b);
  return { a, b, undo: createTripUndo(a) };
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(tripMaps(a).ledger.toJSON()).toEqual(tripMaps(b).ledger.toJSON());
  expect(readBudget(a)).toEqual(readBudget(b));
}

describe("예산 (결정 0099)", () => {
  it("없으면 null이고, 쓰면 금액과 기준을 한 값으로 쓴다. 지우면 키가 없다", () => {
    const doc = new Y.Doc();
    expect(readBudget(doc)).toBeNull();
    expect(setBudget(doc, trip, ORIGIN)).toBe(true);
    expect(readBudget(doc)).toEqual(trip);
    expect(tripMaps(doc).ledger.toJSON()).toEqual({
      budget: { amount: 1_200_000, per: "trip" },
    });
    expect(setBudget(doc, person, ORIGIN)).toBe(true);
    expect(readBudget(doc)).toEqual(person);
    expect(setBudget(doc, null, ORIGIN)).toBe(true);
    expect(tripMaps(doc).ledger.toJSON()).toEqual({});
  });

  it("같은 값이면 쓰지 않고 false다", () => {
    const doc = new Y.Doc();
    setBudget(doc, trip, ORIGIN);
    const updates = vi.fn();
    doc.on("update", updates);
    expect(setBudget(doc, { ...trip }, ORIGIN)).toBe(false);
    const empty = new Y.Doc();
    empty.on("update", updates);
    expect(setBudget(empty, null, ORIGIN)).toBe(false);
    expect(updates).not.toHaveBeenCalled();
  });

  it.each<[string, unknown]>([
    ["0원", { amount: 0, per: "trip" }],
    ["음수", { amount: -1, per: "trip" }],
    ["소수", { amount: 1.5, per: "trip" }],
    ["너무 큰 값", { amount: BUDGET_MAX + 1, per: "trip" }],
    ["모르는 기준", { amount: 1_000, per: "day" }],
  ])("%s은 던지고 아무것도 쓰지 않는다", (_name, value) => {
    const doc = new Y.Doc();
    setBudget(doc, trip, ORIGIN);
    expect(() => setBudget(doc, value as Budget, ORIGIN)).toThrow(RangeError);
    expect(readBudget(doc)).toEqual(trip);
  });

  it.each<[string, unknown]>([
    ["숫자 하나", 1_200_000],
    ["글 금액", { amount: "1200000", per: "trip" }],
    ["기준 없음", { amount: 1_200_000 }],
    ["너무 큰 값", { amount: BUDGET_MAX + 1, per: "person" }],
  ])("문서의 %s은 예산이 없는 것으로 읽고 고치지 않는다", (_name, value) => {
    const doc = new Y.Doc();
    tripMaps(doc).ledger.set("budget", value);
    expect(readBudget(doc)).toBeNull();
    expect(tripMaps(doc).ledger.get("budget")).toEqual(value);
  });

  it("가장 큰 예산까지 받는다", () => {
    const doc = new Y.Doc();
    setBudget(doc, { amount: BUDGET_MAX, per: "person" }, ORIGIN);
    expect(readBudget(doc)?.amount).toBe(BUDGET_MAX);
  });

  it("바뀌면 알리고, 끄면 알리지 않는다", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const off = observeBudget(doc, listener);
    setBudget(doc, trip, ORIGIN);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    setBudget(doc, null, ORIGIN);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("넣기, 바꾸기, 지우기가 저마다 되돌리기 한 단계다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    setBudget(doc, trip, undo.origin);
    setBudget(doc, person, undo.origin);
    setBudget(doc, null, undo.origin);
    undo.undo();
    expect(readBudget(doc)).toEqual(person);
    undo.undo();
    expect(readBudget(doc)).toEqual(trip);
    undo.undo();
    expect(readBudget(doc)).toBeNull();
  });
});

describe.each([true, false])("예산을 동시에 고치기 (a가 남음: %s)", (aWins) => {
  it("한 사람이 기준을, 남이 금액을 바꿔도 섞이지 않고 한 사람의 예산이 통째로 남는다", () => {
    const { a, b } = twoDocs(aWins, trip);
    setBudget(a, { amount: 300_000, per: "person" }, ORIGIN);
    setBudget(b, { amount: 1_500_000, per: "trip" }, ORIGIN);
    sync(a, b);
    // "한 사람당 1,500,000원"이 생기지 않는다.
    expect(readBudget(a)).toEqual(
      aWins
        ? { amount: 300_000, per: "person" }
        : { amount: 1_500_000, per: "trip" },
    );
    expectSame(a, b);
  });

  it("둘이 처음 예산을 동시에 넣어도 한 사람의 예산이 남는다", () => {
    const { a, b } = twoDocs(aWins);
    setBudget(a, trip, ORIGIN);
    setBudget(b, person, ORIGIN);
    sync(a, b);
    expect(readBudget(a)).toEqual(aWins ? trip : person);
    expectSame(a, b);
  });

  it("한 사람이 지우는 동안 남이 고치면 고친 예산이 남는다", () => {
    const { a, b } = twoDocs(aWins, trip);
    setBudget(a, null, ORIGIN);
    setBudget(b, person, ORIGIN);
    sync(a, b);
    expect(readBudget(a)).toEqual(person);
    expectSame(a, b);
  });

  it("동시에 고쳐 이긴 쪽이 되돌리면 고치기 전 예산으로 돌아가고, 진 쪽의 값은 살아나지 않는다", () => {
    const { a, b, undo } = twoDocs(aWins, trip);
    const undoB = createTripUndo(b);
    setBudget(a, person, undo.origin);
    setBudget(b, { amount: 500_000, per: "person" }, undoB.origin);
    sync(a, b);
    expect((aWins ? undo : undoB).undo()).toBe(true);
    sync(a, b);
    expect(readBudget(a)).toEqual(trip);
    expectSame(a, b);
  });

  it("남이 나중에 바꾼 예산은 내 되돌리기가 덮지 않는다", () => {
    const { a, b, undo } = twoDocs(aWins, trip);
    setBudget(a, person, undo.origin);
    sync(a, b);
    setBudget(b, { amount: 500_000, per: "person" }, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readBudget(a)).toEqual({ amount: 500_000, per: "person" });
    expectSame(a, b);
  });
});
