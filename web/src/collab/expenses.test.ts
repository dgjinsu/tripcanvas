import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addExpense,
  deleteExpense,
  EXPENSE_AMOUNT_MAX,
  EXPENSE_TEXT_MAX,
  EXPENSES_MAX,
  observeExpenses,
  readExpenses,
  updateExpense,
  type ExpenseFields,
} from "./expenses";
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

const dinner: ExpenseFields = {
  text: "저녁",
  amount: 30_000,
  payer: "u1",
  sharers: ["u1", "u2", "u3"],
  day: 1,
};

const add = (
  doc: Y.Doc,
  id: string,
  patch: Partial<ExpenseFields> = {},
  origin: object | symbol = ORIGIN,
) => addExpense(doc, { ...dinner, ...patch }, { origin, newId: () => id });

const dump = (doc: Y.Doc) => {
  const maps = tripMaps(doc);
  return [
    maps.expenseItems,
    maps.expenseAmounts,
    maps.expensePayers,
    maps.expenseSharers,
    maps.expenseDays,
  ].map((map) => map.toJSON());
};

/** 저녁 한 줄이 있는 같은 문서 둘. 되돌리기는 a의 것이다 */
function twoDocs(aWins: boolean) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  // 같은 키에 동시에 쓰면 clientID가 큰 쪽이 남는다. 두 경우를 모두 본다.
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  add(a, "e1");
  sync(a, b);
  return { a, b, undo: createTripUndo(a) };
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(dump(a)).toEqual(dump(b));
  expect(readExpenses(a)).toEqual(readExpenses(b));
}

describe("가계부 넣기와 읽기", () => {
  it("적은 순서대로 읽고, 글을 다듬고, 나눌 사람은 겹치지 않는 코드 순서로 쓴다", () => {
    const doc = new Y.Doc();
    add(doc, "z", { text: " 저녁 ", sharers: ["u3", "u1", "u3"] });
    add(doc, "a", { text: "택시", day: null });
    expect(readExpenses(doc)).toEqual([
      { ...dinner, id: "z", sharers: ["u1", "u3"] },
      { ...dinner, id: "a", text: "택시", day: null },
    ]);
  });

  it.each<[string, Partial<ExpenseFields>]>([
    ["빈 글", { text: "  " }],
    ["긴 글", { text: "가".repeat(EXPENSE_TEXT_MAX + 1) }],
    ["0원", { amount: 0 }],
    ["음수", { amount: -1_000 }],
    ["소수", { amount: 0.5 }],
    ["너무 큰 값", { amount: EXPENSE_AMOUNT_MAX + 1 }],
    ["NaN", { amount: Number.NaN }],
    ["낸 사람 없음", { payer: "" }],
    ["나눌 사람 없음", { sharers: [] }],
    ["Day 0", { day: 0 }],
  ])("%s은 던지고 아무것도 쓰지 않는다", (_name, patch) => {
    const doc = new Y.Doc();
    add(doc, "e1");
    const before = dump(doc);
    expect(() => add(doc, "e2", patch)).toThrow(RangeError);
    expect(() => updateExpense(doc, "e1", patch, ORIGIN)).toThrow(RangeError);
    expect(dump(doc)).toEqual(before);
  });

  it("꽉 차면 넣지 않는다. 동시에 넣어 넘은 것은 모두 읽는다", () => {
    const a = new Y.Doc();
    for (let i = 1; i < EXPENSES_MAX; i += 1) {
      add(a, `e${i}`);
    }
    const b = new Y.Doc();
    sync(a, b);
    add(a, "a-last");
    add(b, "b-last");
    expect(add(a, "over")).toBeNull();
    sync(a, b);
    expect(readExpenses(a)).toHaveLength(EXPENSES_MAX + 1);
    expectSame(a, b);
  });

  it("네 값 가운데 하나라도 없거나 틀린 줄은 읽지 않는다. Day만 틀리면 Day 없이 읽는다", () => {
    const doc = new Y.Doc();
    const ids = ["item", "amount", "payer", "sharers", "person", "day", "ok"];
    for (const id of ids) {
      add(doc, id);
    }
    const maps = tripMaps(doc);
    maps.expenseItems.set("item", { text: " " });
    maps.expenseAmounts.set("amount", "30000");
    maps.expensePayers.delete("payer");
    maps.expenseSharers.set("sharers", []);
    maps.expenseSharers.set("person", ["u1", 2]);
    maps.expenseDays.set("day", "1");
    maps.expenseAmounts.set("orphan", 5_000);
    expect(readExpenses(doc).map((e) => [e.id, e.day])).toEqual([
      ["day", null],
      ["ok", 1],
    ]);
  });

  it("바뀐 맵마다 알리고, 끄면 알리지 않는다", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const off = observeExpenses(doc, listener);
    add(doc, "e1");
    expect(listener).toHaveBeenCalledTimes(5);
    updateExpense(doc, "e1", { day: null }, ORIGIN);
    expect(listener).toHaveBeenCalledTimes(6);
    off();
    deleteExpense(doc, "e1", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(6);
  });
});

describe("가계부 고치기", () => {
  it("넘긴 칸만 고치고, 같은 값은 쓰지 않는다. 없는 줄이면 false다", () => {
    const doc = new Y.Doc();
    add(doc, "e1");
    const updates = vi.fn();
    doc.on("update", updates);
    const same = { ...dinner, sharers: ["u3", "u2", "u1"] };
    expect(updateExpense(doc, "e1", same, ORIGIN)).toBe(true);
    expect(updates).not.toHaveBeenCalled();
    updateExpense(doc, "e1", { amount: 45_000, day: null }, ORIGIN);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(readExpenses(doc)).toEqual([
      { ...dinner, id: "e1", amount: 45_000, day: null },
    ]);
    expect(updateExpense(doc, "none", { amount: 1 }, ORIGIN)).toBe(false);
    expect(deleteExpense(doc, "none", ORIGIN)).toBe(false);
  });
});

describe.each([true, false])("동시에 고치기 (a가 남음: %s)", (aWins) => {
  it("서로 다른 칸은 둘 다 남는다", () => {
    const { a, b } = twoDocs(aWins);
    updateExpense(a, "e1", { amount: 50_000 }, ORIGIN);
    updateExpense(a, "e1", { text: "저녁 회" }, ORIGIN);
    updateExpense(b, "e1", { payer: "u2" }, ORIGIN);
    updateExpense(b, "e1", { sharers: ["u1", "u2"], day: 2 }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)).toEqual([
      {
        id: "e1",
        text: "저녁 회",
        amount: 50_000,
        payer: "u2",
        sharers: ["u1", "u2"],
        day: 2,
      },
    ]);
    expectSame(a, b);
  });

  it("나눌 사람을 서로 다르게 빼도 한 사람의 결과가 온전히 남는다. 아무도 안 나누는 줄이 되지 않는다", () => {
    const { a, b } = twoDocs(aWins);
    updateExpense(a, "e1", { sharers: ["u1"] }, ORIGIN);
    updateExpense(b, "e1", { sharers: ["u2"] }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)[0]?.sharers).toEqual([aWins ? "u1" : "u2"]);
    expectSame(a, b);
  });

  it.each<[string, Partial<ExpenseFields>]>([
    ["글", { text: "저녁 회" }],
    ["금액", { amount: 50_000 }],
    ["낸 사람", { payer: "u2" }],
    ["나눌 사람", { sharers: ["u1", "u2"] }],
    ["Day", { day: 2 }],
  ])(
    "지우는 동안 남이 %s을 고치면 지워지고, 되돌리면 고친 값으로 돌아온다",
    (_name, patch) => {
      const { a, b, undo } = twoDocs(aWins);
      deleteExpense(a, "e1", undo.origin);
      updateExpense(b, "e1", patch, ORIGIN);
      sync(a, b);
      expect(readExpenses(a)).toEqual([]);
      expectSame(a, b);
      expect(undo.undo()).toBe(true);
      sync(a, b);
      expect(readExpenses(a)).toEqual([{ ...dinner, id: "e1", ...patch }]);
      expectSame(a, b);
    },
  );

  it("둘이 같은 줄을 지우면 지워진다", () => {
    const { a, b } = twoDocs(aWins);
    deleteExpense(a, "e1", ORIGIN);
    deleteExpense(b, "e1", ORIGIN);
    sync(a, b);
    expect(dump(a)).toEqual([{}, {}, {}, {}, {}]);
    expectSame(a, b);
  });

  it("둘이 동시에 넣으면 둘 다 남고 순서가 같다", () => {
    const { a, b } = twoDocs(aWins);
    add(a, "y", { text: "카페" });
    add(b, "x", { text: "택시" });
    sync(a, b);
    expect(readExpenses(a).map((e) => e.id)).toEqual(["e1", "x", "y"]);
    expectSame(a, b);
  });

  it("내가 고친 뒤 남이 지운 줄은 되돌려도 살아나지 않는다", () => {
    const { a, b, undo } = twoDocs(aWins);
    updateExpense(a, "e1", { amount: 50_000 }, undo.origin);
    sync(a, b);
    deleteExpense(b, "e1", ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readExpenses(a)).toEqual([]);
    expectSame(a, b);
  });
});

describe("가계부 되돌리기", () => {
  it("넣기, 고치기, 지우기가 저마다 한 단계다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    add(doc, "e1", {}, undo.origin);
    updateExpense(
      doc,
      "e1",
      { amount: 1, payer: "u3", sharers: ["u3"], day: null },
      undo.origin,
    );
    deleteExpense(doc, "e1", undo.origin);
    undo.undo();
    expect(readExpenses(doc)[0]).toMatchObject({ amount: 1, payer: "u3" });
    undo.undo();
    expect(readExpenses(doc)).toEqual([{ ...dinner, id: "e1" }]);
    undo.undo();
    expect(readExpenses(doc)).toEqual([]);
    undo.redo();
    expect(readExpenses(doc)).toEqual([{ ...dinner, id: "e1" }]);
  });

  it("남이 나중에 고친 금액은 내 되돌리기가 덮지 않는다", () => {
    const { a, b, undo } = twoDocs(true);
    updateExpense(a, "e1", { amount: 50_000 }, undo.origin);
    sync(a, b);
    updateExpense(b, "e1", { amount: 40_000 }, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readExpenses(a)[0]?.amount).toBe(40_000);
    expectSame(a, b);
  });

  it("넣기를 되돌리면 남이 한 칸을 고쳤어도 줄이 사라진다. 다시 하면 고친 값으로 돌아온다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const undo = createTripUndo(a);
    add(a, "e1", {}, undo.origin);
    sync(a, b);
    updateExpense(b, "e1", { amount: 40_000 }, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readExpenses(a)).toEqual([]);
    expectSame(a, b);
    undo.redo();
    expect(readExpenses(a)[0]?.amount).toBe(40_000);
  });
});
