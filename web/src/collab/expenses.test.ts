import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addExpense,
  deleteExpense,
  EXPENSE_AMOUNT_MAX,
  EXPENSE_TEXT_MAX,
  EXPENSES_MAX,
  EXPENSE_CATEGORIES,
  observeExpenses,
  readExpenses,
  updateExpense,
  type ExpenseFields,
} from "./expenses";
import { KRW, moneyWon, won, type Money } from "./money";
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
  money: won(30_000),
  payer: "u1",
  sharers: ["u1", "u2", "u3"],
  day: 1,
};

/** 읽은 줄. 원화 값은 돈에서 셈한다 */
const read = (id: string, patch: Partial<ExpenseFields> = {}) => {
  const fields = { ...dinner, ...patch };
  return { category: null, ...fields, id, won: moneyWon(fields.money) };
};

const ramen: Money = { currency: "JPY", amount: 4_800, rate: 8.3145 };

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
    maps.expenseCategories,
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
      read("z", { sharers: ["u1", "u3"] }),
      read("a", { text: "택시", day: null }),
    ]);
  });

  it.each<[string, Partial<ExpenseFields>]>([
    ["빈 글", { text: "  " }],
    ["긴 글", { text: "가".repeat(EXPENSE_TEXT_MAX + 1) }],
    ["0원", { money: won(0) }],
    ["음수", { money: won(-1_000) }],
    ["소수", { money: won(0.5) }],
    ["너무 큰 값", { money: won(EXPENSE_AMOUNT_MAX + 1) }],
    ["NaN", { money: won(Number.NaN) }],
    ["환율이 1이 아닌 원", { money: { ...won(1_000), rate: 2 } }],
    ["소문자 통화", { money: { ...ramen, currency: "jpy" } }],
    ["소수 4자리", { money: { ...ramen, amount: 12.3456 } }],
    ["환율 0", { money: { ...ramen, rate: 0 } }],
    ["원화로 1억 원 넘음", { money: { ...ramen, amount: 20_000_000 } }],
    ["원화로 1원 안 됨", { money: { currency: "VND", amount: 5, rate: 0.05 } }],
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
    const ids = [
      "item",
      "amount",
      "krw-object",
      "rate-text",
      "payer",
      "sharers",
      "person",
      "day",
      "ok",
    ];
    for (const id of ids) {
      add(doc, id);
    }
    const maps = tripMaps(doc);
    maps.expenseItems.set("item", { text: " " });
    maps.expenseAmounts.set("amount", "30000");
    maps.expenseAmounts.set("krw-object", {
      currency: "KRW",
      amount: 1,
      rate: 1,
    });
    maps.expenseAmounts.set("rate-text", { ...ramen, rate: "8.3" });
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
    updateExpense(doc, "e1", { money: won(45_000), day: null }, ORIGIN);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(readExpenses(doc)).toEqual([
      read("e1", { money: won(45_000), day: null }),
    ]);
    expect(updateExpense(doc, "none", { money: won(1) }, ORIGIN)).toBe(false);
    expect(deleteExpense(doc, "none", ORIGIN)).toBe(false);
  });
});

describe.each([true, false])("동시에 고치기 (a가 남음: %s)", (aWins) => {
  it("서로 다른 칸은 둘 다 남는다", () => {
    const { a, b } = twoDocs(aWins);
    updateExpense(a, "e1", { money: won(50_000) }, ORIGIN);
    updateExpense(a, "e1", { text: "저녁 회" }, ORIGIN);
    updateExpense(b, "e1", { payer: "u2" }, ORIGIN);
    updateExpense(b, "e1", { sharers: ["u1", "u2"], day: 2 }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)).toEqual([
      {
        id: "e1",
        text: "저녁 회",
        money: won(50_000),
        won: 50_000,
        payer: "u2",
        sharers: ["u1", "u2"],
        day: 2,
        category: null,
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
    ["금액", { money: won(50_000) }],
    ["통화", { money: ramen }],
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
      expect(readExpenses(a)).toEqual([read("e1", patch)]);
      expectSame(a, b);
    },
  );

  it("둘이 같은 줄을 지우면 지워진다", () => {
    const { a, b } = twoDocs(aWins);
    deleteExpense(a, "e1", ORIGIN);
    deleteExpense(b, "e1", ORIGIN);
    sync(a, b);
    expect(dump(a)).toEqual([{}, {}, {}, {}, {}, {}]);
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
    updateExpense(a, "e1", { money: won(50_000) }, undo.origin);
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
      { money: ramen, payer: "u3", sharers: ["u3"], day: null },
      undo.origin,
    );
    deleteExpense(doc, "e1", undo.origin);
    undo.undo();
    expect(readExpenses(doc)[0]).toMatchObject({ money: ramen, payer: "u3" });
    undo.undo();
    expect(readExpenses(doc)).toEqual([read("e1")]);
    undo.undo();
    expect(readExpenses(doc)).toEqual([]);
    undo.redo();
    expect(readExpenses(doc)).toEqual([read("e1")]);
  });

  it("남이 나중에 고친 금액은 내 되돌리기가 덮지 않는다", () => {
    const { a, b, undo } = twoDocs(true);
    updateExpense(a, "e1", { money: won(50_000) }, undo.origin);
    sync(a, b);
    updateExpense(b, "e1", { money: won(40_000) }, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readExpenses(a)[0]?.won).toBe(40_000);
    expectSame(a, b);
  });

  it("넣기를 되돌리면 남이 한 칸을 고쳤어도 줄이 사라진다. 다시 하면 고친 값으로 돌아온다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const undo = createTripUndo(a);
    add(a, "e1", {}, undo.origin);
    sync(a, b);
    updateExpense(b, "e1", { money: won(40_000) }, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readExpenses(a)).toEqual([]);
    expectSame(a, b);
    undo.redo();
    expect(readExpenses(a)[0]?.won).toBe(40_000);
  });
});

describe("원이 아닌 통화 (결정 0094)", () => {
  it("통화, 금액, 환율을 한 값으로 쓰고 원화 값을 셈한다. 원은 옛 화면이 읽는 정수로 쓴다", () => {
    const doc = new Y.Doc();
    add(doc, "e1", { money: ramen });
    add(doc, "e2");
    const maps = tripMaps(doc);
    expect(maps.expenseAmounts.get("e1")).toEqual(ramen);
    expect(maps.expenseAmounts.get("e2")).toBe(30_000);
    // 4,800 × 8.3145 = 39,909.6
    expect(readExpenses(doc)[0]).toEqual(read("e1", { money: ramen }));
    expect(readExpenses(doc)[0]?.won).toBe(39_910);
  });

  it("이 결정 전의 화면처럼 정수만 금액으로 읽으면 다른 통화의 줄은 보이지 않는다", () => {
    const doc = new Y.Doc();
    add(doc, "yen", { money: ramen });
    add(doc, "won");
    // 결정 0064의 화면은 `expenseAmounts`가 1~1억의 정수일 때만 줄로 읽었다.
    const oldRead = [...tripMaps(doc).expenseAmounts.entries()]
      .filter(([, value]) => Number.isInteger(value))
      .map(([id]) => id);
    expect(oldRead).toEqual(["won"]);
  });

  it("통화가 없는 옛 줄은 원이다", () => {
    const doc = new Y.Doc();
    add(doc, "e1");
    expect(readExpenses(doc)[0]?.money).toEqual({
      currency: KRW,
      amount: 30_000,
      rate: 1,
    });
  });

  it("같은 돈이면 쓰지 않고, 하나만 바꿔도 셋을 함께 쓴다", () => {
    const doc = new Y.Doc();
    add(doc, "e1", { money: ramen });
    const updates = vi.fn();
    doc.on("update", updates);
    updateExpense(doc, "e1", { money: { ...ramen } }, ORIGIN);
    expect(updates).not.toHaveBeenCalled();
    updateExpense(doc, "e1", { money: { ...ramen, rate: 9 } }, ORIGIN);
    expect(tripMaps(doc).expenseAmounts.get("e1")).toEqual({
      ...ramen,
      rate: 9,
    });
    expect(readExpenses(doc)[0]?.won).toBe(43_200);
  });
});

describe.each([true, false])(
  "원이 아닌 통화를 동시에 고치기 (a가 남음: %s)",
  (aWins) => {
    it("한 사람이 통화를 바꾸는 동안 남이 원 금액을 고치면 한 사람의 돈이 통째로 남는다", () => {
      const { a, b } = twoDocs(aWins);
      updateExpense(a, "e1", { money: ramen }, ORIGIN);
      updateExpense(b, "e1", { money: won(45_000) }, ORIGIN);
      sync(a, b);
      // 엔 통화에 원 금액이 붙는 것처럼 섞이지 않는다.
      expect(readExpenses(a)[0]?.money).toEqual(aWins ? ramen : won(45_000));
      expectSame(a, b);
    });

    it("같은 줄의 금액과 환율을 동시에 고치면 한 사람의 값만 남는다", () => {
      const { a, b } = twoDocs(aWins);
      updateExpense(a, "e1", { money: ramen }, ORIGIN);
      sync(a, b);
      updateExpense(a, "e1", { money: { ...ramen, amount: 5_200 } }, ORIGIN);
      updateExpense(b, "e1", { money: { ...ramen, rate: 9.1 } }, ORIGIN);
      sync(a, b);
      expect(readExpenses(a)[0]?.money).toEqual(
        aWins ? { ...ramen, amount: 5_200 } : { ...ramen, rate: 9.1 },
      );
      expectSame(a, b);
    });

    it("돈과 다른 칸은 둘 다 남는다", () => {
      const { a, b } = twoDocs(aWins);
      updateExpense(a, "e1", { money: ramen }, ORIGIN);
      updateExpense(b, "e1", { payer: "u2", text: "라멘" }, ORIGIN);
      sync(a, b);
      expect(readExpenses(a)).toEqual([
        read("e1", { money: ramen, payer: "u2", text: "라멘" }),
      ]);
      expectSame(a, b);
    });

    it("다른 통화로 동시에 넣은 줄은 둘 다 남는다", () => {
      const { a, b } = twoDocs(aWins);
      add(a, "y", { money: ramen });
      add(b, "x", {
        money: { currency: "USD", amount: 12.5, rate: 1_344.13 },
      });
      sync(a, b);
      expect(readExpenses(a).map((e) => [e.id, e.won])).toEqual([
        ["e1", 30_000],
        ["x", 16_802],
        ["y", 39_910],
      ]);
      expectSame(a, b);
    });
  },
);

describe("분류 (결정 0099)", () => {
  it("넣고 고치고 지운다. 빼고 넣으면 분류가 없는 줄이다", () => {
    const doc = new Y.Doc();
    add(doc, "e1", { category: "food" });
    add(doc, "e2");
    expect(readExpenses(doc).map((e) => e.category)).toEqual(["food", null]);
    expect(tripMaps(doc).expenseCategories.has("e2")).toBe(false);
    updateExpense(doc, "e1", { category: "ticket" }, ORIGIN);
    updateExpense(doc, "e2", { category: "transport" }, ORIGIN);
    expect(readExpenses(doc).map((e) => e.category)).toEqual([
      "ticket",
      "transport",
    ]);
    updateExpense(doc, "e1", { category: null }, ORIGIN);
    expect(tripMaps(doc).expenseCategories.has("e1")).toBe(false);
    deleteExpense(doc, "e2", ORIGIN);
    expect(tripMaps(doc).expenseCategories.toJSON()).toEqual({});
  });

  it("여섯 분류를 받고, 모르는 분류는 던지고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    for (const category of EXPENSE_CATEGORIES) {
      add(doc, category, { category });
    }
    expect(readExpenses(doc).map((e) => e.category)).toEqual([
      ...EXPENSE_CATEGORIES,
    ]);
    const before = dump(doc);
    const wrong = { category: "cafe" } as unknown as Partial<ExpenseFields>;
    expect(() => add(doc, "x", wrong)).toThrow(RangeError);
    expect(() => updateExpense(doc, "food", wrong, ORIGIN)).toThrow(RangeError);
    expect(dump(doc)).toEqual(before);
  });

  it("분류가 틀려도 줄은 읽는다. 사람이 분류를 고르지 않으면 모르는 코드를 덮지 않는다", () => {
    const doc = new Y.Doc();
    add(doc, "e1");
    // 다음 판의 화면이 쓴 분류
    tripMaps(doc).expenseCategories.set("e1", "gift");
    expect(readExpenses(doc)).toEqual([read("e1")]);
    updateExpense(doc, "e1", { text: "저녁 회", category: null }, ORIGIN);
    expect(tripMaps(doc).expenseCategories.get("e1")).toBe("gift");
    updateExpense(doc, "e1", { category: "food" }, ORIGIN);
    expect(tripMaps(doc).expenseCategories.get("e1")).toBe("food");
  });

  it("같은 분류면 쓰지 않고, 바뀐 맵을 알린다", () => {
    const doc = new Y.Doc();
    add(doc, "e1", { category: "food" });
    const updates = vi.fn();
    doc.on("update", updates);
    updateExpense(doc, "e1", { category: "food" }, ORIGIN);
    expect(updates).not.toHaveBeenCalled();
    const listener = vi.fn();
    observeExpenses(doc, listener);
    updateExpense(doc, "e1", { category: "other" }, ORIGIN);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("고치기와 지우기의 되돌리기에 분류가 함께 든다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    add(doc, "e1", { category: "food" }, undo.origin);
    updateExpense(doc, "e1", { category: "lodging" }, undo.origin);
    deleteExpense(doc, "e1", undo.origin);
    undo.undo();
    expect(readExpenses(doc)[0]?.category).toBe("lodging");
    undo.undo();
    expect(readExpenses(doc)[0]?.category).toBe("food");
  });

  it("이 결정 전의 화면처럼 다섯 맵만 지우면 분류만 남고 읽히지 않는다. 되돌리면 분류도 돌아온다", () => {
    const doc = new Y.Doc();
    add(doc, "e1", { category: "food" });
    const old = new Y.UndoManager(
      [
        tripMaps(doc).expenseItems,
        tripMaps(doc).expenseAmounts,
        tripMaps(doc).expensePayers,
        tripMaps(doc).expenseSharers,
        tripMaps(doc).expenseDays,
      ],
      { trackedOrigins: new Set([ORIGIN]) },
    );
    doc.transact(() => {
      for (const map of [
        tripMaps(doc).expenseItems,
        tripMaps(doc).expenseAmounts,
        tripMaps(doc).expensePayers,
        tripMaps(doc).expenseSharers,
        tripMaps(doc).expenseDays,
      ]) {
        map.delete("e1");
      }
    }, ORIGIN);
    expect(readExpenses(doc)).toEqual([]);
    expect(tripMaps(doc).expenseCategories.get("e1")).toBe("food");
    old.undo();
    expect(readExpenses(doc)).toEqual([read("e1", { category: "food" })]);
  });
});

describe.each([true, false])("분류를 동시에 고치기 (a가 남음: %s)", (aWins) => {
  it("한 사람이 금액을 고치는 동안 남이 분류를 골라도 둘 다 남는다", () => {
    const { a, b } = twoDocs(aWins);
    updateExpense(a, "e1", { money: ramen }, ORIGIN);
    updateExpense(b, "e1", { category: "food" }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)).toEqual([
      read("e1", { money: ramen, category: "food" }),
    ]);
    expectSame(a, b);
  });

  it("같은 줄의 분류를 서로 다르게 고르면 한 사람의 분류만 남는다", () => {
    const { a, b } = twoDocs(aWins);
    updateExpense(a, "e1", { category: "food" }, ORIGIN);
    updateExpense(b, "e1", { category: "shopping" }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)[0]?.category).toBe(aWins ? "food" : "shopping");
    expectSame(a, b);
  });

  it("분류를 동시에 골라 이긴 쪽이 되돌리면 고르기 전 분류로 돌아간다", () => {
    const { a, b, undo } = twoDocs(aWins);
    updateExpense(a, "e1", { category: "food" }, ORIGIN);
    sync(a, b);
    const undoB = createTripUndo(b);
    updateExpense(a, "e1", { category: "ticket" }, undo.origin);
    updateExpense(b, "e1", { category: "shopping" }, undoB.origin);
    sync(a, b);
    expect((aWins ? undo : undoB).undo()).toBe(true);
    sync(a, b);
    expect(readExpenses(a)[0]?.category).toBe("food");
    expectSame(a, b);
  });

  it("지우는 동안 남이 분류를 고르면 지워지고, 되돌리면 고른 분류로 돌아온다", () => {
    const { a, b, undo } = twoDocs(aWins);
    deleteExpense(a, "e1", undo.origin);
    updateExpense(b, "e1", { category: "ticket" }, ORIGIN);
    sync(a, b);
    expect(readExpenses(a)).toEqual([]);
    expectSame(a, b);
    expect(undo.undo()).toBe(true);
    sync(a, b);
    expect(readExpenses(a)).toEqual([read("e1", { category: "ticket" })]);
    expectSame(a, b);
  });
});
