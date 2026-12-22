import { describe, expect, it } from "vitest";
import type { Expense } from "../collab/expenses";
import { moneyWon, won, type Money } from "../collab/money";
import type { Payment } from "../collab/payments";
import {
  activePeople,
  amountCaret,
  buildLedger,
  changedFields,
  checkExpenseDraft,
  expenseDraft,
  lastRate,
  ledgerPeople,
  newExpenseDraft,
  openExpense,
  personOptions,
  shareHint,
  typedAmount,
  wonHint,
  type ExpenseDraft,
} from "./ledgerViews";

const people = [
  { id: "u1", nickname: "지민" },
  { id: "u2", nickname: "준호" },
  { id: "u3", nickname: "민지" },
  { id: "u4", nickname: "서연", removed: true },
];
const everyone = ["u1", "u2", "u3"];
const trip = { title: "부산 여행", dayCount: 3 };

type ExpensePatch = Partial<Omit<Expense, "money" | "won">> & {
  /** 원 금액. `money`를 주면 쓰지 않는다 */
  amount?: number;
  money?: Money;
};

const expense = (
  id: string,
  { amount = 30_000, money = won(amount), ...patch }: ExpensePatch = {},
): Expense => ({
  id,
  text: id,
  money,
  won: moneyWon(money),
  payer: "u1",
  sharers: everyone,
  day: null,
  category: null,
  ...patch,
});

const yen = (amount: number, rate = 8.3145): Money => ({
  currency: "JPY",
  amount,
  rate,
});

const ledgerOf = (...expenses: Expense[]) =>
  buildLedger(expenses, people, "u2", trip);

describe("가계부 보기", () => {
  it("합, 내 몫, 정산, 붙여 넣을 글을 만든다", () => {
    const ledger = ledgerOf(
      expense("저녁", { amount: 36_000 }),
      expense("커피", { amount: 10_000, payer: "u3", sharers: ["u1", "u3"] }),
    );
    expect(ledger.total).toBe("46,000원");
    expect(ledger.myShare).toBe("12,000원");
    expect(ledger.rows.map((row) => row.expense.id)).toEqual(["커피", "저녁"]);
    expect(ledger.transfers).toEqual([
      {
        from: "준호",
        to: "지민",
        amount: "12,000원",
        mine: true,
        payment: { from: "u2", to: "u1", won: 12_000 },
        toMe: false,
      },
      {
        from: "민지",
        to: "지민",
        amount: "7,000원",
        mine: false,
        payment: { from: "u3", to: "u1", won: 7_000 },
        toMe: false,
      },
    ]);
    expect(ledger.payments).toEqual([]);
    expect(ledger.settled).toBe(false);
    expect(ledger.text).toBe(
      "부산 여행 정산\n쓴 돈 46,000원\n준호 → 지민 12,000원\n민지 → 지민 7,000원",
    );
  });

  it("주고받을 것이 없으면 글에도 그렇게 적는다", () => {
    const ledger = ledgerOf(expense("택시", { sharers: ["u1"] }));
    expect(ledger.transfers).toEqual([]);
    expect(ledger.myShare).toBe("0원");
    expect(ledger.text).toContain("서로 보낼 돈이 없어요.");
  });

  it("누가 냈고 누가 나누는지 적는다. 기간 밖 Day는 적지 않는다", () => {
    const note = (patch: ExpensePatch) =>
      ledgerOf(expense("a", patch)).rows[0]?.note;
    expect(note({ day: 2 })).toBe("Day 2 · 지민이 냈어요 · 3명 모두 나눠요");
    expect(note({ day: 4, payer: "u2", sharers: ["u2"] })).toBe(
      "내가 냈어요 · 내 몫이에요",
    );
    expect(note({ sharers: ["u3"] })).toBe("지민이 냈어요 · 민지 몫이에요");
    expect(note({ payer: "u4", sharers: ["u1", "u2", "u4"] })).toBe(
      "나간 서연이 냈어요 · 3명이 나눠요: 나, 지민, 나간 서연",
    );
    // 분류는 맨 앞에 적는다(결정 0099).
    expect(note({ day: 1, category: "food" })).toBe(
      "식비 · Day 1 · 지민이 냈어요 · 3명 모두 나눠요",
    );
  });

  it("내보낸 사람과 모르는 사람이 낸 돈과 몫도 정산에 든다", () => {
    const ledger = ledgerOf(
      expense("숙소", { payer: "u4", amount: 40_000, sharers: ["u2", "u4"] }),
      expense("택시", { payer: "u9", amount: 9_000, sharers: ["u1"] }),
    );
    expect(ledger.total).toBe("49,000원");
    expect(ledger.transfers).toMatchObject([
      { from: "준호", to: "나간 서연", amount: "20,000원", mine: true },
      { from: "지민", to: "알 수 없는 사람", amount: "9,000원", mine: false },
    ]);
  });

  it("나중에 들어온 사람은 이미 적은 줄의 몫을 바꾸지 않는다", () => {
    const after = buildLedger(
      [expense("저녁")],
      [...people, { id: "u5", nickname: "새봄" }],
      "u2",
      trip,
    );
    expect(after.transfers).toEqual(ledgerOf(expense("저녁")).transfers);
    expect(after.rows[0]?.note).toContain("3명이 나눠요: 나, 지민, 민지");
  });

  it("고를 사람은 내가 먼저다. 내보낸 사람은 그 줄에 있을 때만 나온다", () => {
    const labels = (keep?: string[]) =>
      personOptions(people, "u2", keep).map((p) => p.label);
    expect(labels()).toEqual(["준호 (나)", "지민", "민지"]);
    expect(labels(["u4", "u1"])).toEqual([
      "준호 (나)",
      "지민",
      "민지",
      "나간 서연",
    ]);
  });

  it("나오는 참여자 id를 모두 모은다", () => {
    expect(
      ledgerPeople([expense("a", { payer: "u9", sharers: ["u1"] })]),
    ).toEqual(["u9", "u1"]);
  });
});

describe("정산대로 보낸 돈 (결정 0100)", () => {
  // 이 기기의 시간대와 상관없이 같은 날짜가 되게 낮 시각으로 짓는다.
  const noon = (day: number) => new Date(2026, 11, day, 12).getTime();
  const payment = (patch: Partial<Payment> = {}): Payment => ({
    id: "u2:u1:1",
    from: "u2",
    to: "u1",
    won: 12_000,
    by: "u2",
    at: noon(22),
    received: null,
    ...patch,
  });
  const dinner = () => [
    expense("저녁", { amount: 36_000 }),
    expense("커피", { amount: 10_000, payer: "u3", sharers: ["u1", "u3"] }),
  ];
  const paid = (meId: string, ...payments: Payment[]) =>
    buildLedger(dinner(), people, meId, trip, payments);

  it("보낸 돈은 정산에서 빠지고 쓴 돈과 내 몫은 그대로다", () => {
    const ledger = paid("u2", payment());
    expect(ledger.total).toBe("46,000원");
    expect(ledger.myShare).toBe("12,000원");
    expect(ledger.transfers).toMatchObject([
      { from: "민지", to: "지민", amount: "7,000원" },
    ]);
    expect(ledger.payments).toEqual([
      {
        payment: payment(),
        from: "준호",
        to: "지민",
        amount: "12,000원",
        note: "12월 22일 · 내가 적었어요 · 확인 전",
        awaitingMe: false,
      },
    ]);
    expect(ledger.settled).toBe(false);
    expect(ledger.text).toBe(
      "부산 여행 정산\n쓴 돈 46,000원\n민지 → 지민 7,000원\n보낸 돈\n준호 → 지민 12,000원",
    );
  });

  it("다 보내면 정산을 마쳤다고 적는다", () => {
    const ledger = paid(
      "u1",
      payment(),
      payment({ id: "u3:u1:1", from: "u3", won: 7_000, at: noon(23) }),
    );
    expect(ledger.transfers).toEqual([]);
    expect(ledger.settled).toBe(true);
    expect(ledger.payments.map((p) => p.payment.id)).toEqual([
      "u3:u1:1",
      "u2:u1:1",
    ]);
    expect(ledger.text).toBe(
      "부산 여행 정산\n쓴 돈 46,000원\n정산을 다 마쳤어요.\n보낸 돈\n준호 → 지민 12,000원\n민지 → 지민 7,000원",
    );
  });

  it("보낸 뒤 쓴 돈이 늘면 남은 돈만, 줄면 돌려줄 돈이 나온다", () => {
    const more = buildLedger(
      [...dinner(), expense("택시", { amount: 3_000 })],
      people,
      "u2",
      trip,
      [payment()],
    );
    expect(more.transfers).toContainEqual(
      expect.objectContaining({ from: "준호", to: "지민", amount: "1,000원" }),
    );
    // 지민과 준호만 나눈 돈이 줄어 준호가 더 보냈다.
    const less = buildLedger(
      [expense("저녁", { amount: 20_000, sharers: ["u1", "u2"] })],
      people,
      "u2",
      trip,
      [payment()],
    );
    expect(less.transfers).toEqual([
      expect.objectContaining({
        from: "지민",
        to: "준호",
        amount: "2,000원",
        toMe: true,
        payment: { from: "u1", to: "u2", won: 2_000 },
      }),
    ]);
  });

  it("받는 사람이 나면 단추가 받았어요다", () => {
    expect(paid("u1").transfers.map((t) => t.toMe)).toEqual([true, true]);
    expect(paid("u3").transfers.map((t) => t.toMe)).toEqual([false, false]);
  });

  it("적은 사람과 받았는지 적는다. 받은 사람이 나이고 확인 전이면 기다린다", () => {
    const row = (meId: string, patch: Partial<Payment>) =>
      paid(meId, payment(patch)).payments[0];
    expect(row("u1", {})).toMatchObject({
      note: "12월 22일 · 준호가 적었어요 · 확인 전",
      awaitingMe: true,
    });
    expect(row("u1", { received: noon(23) })).toMatchObject({
      note: "12월 22일 · 준호가 적었어요 · 받았어요",
      awaitingMe: false,
    });
    expect(row("u3", { by: "u1", received: noon(22) })).toMatchObject({
      note: "12월 22일 · 지민이 받았어요",
      awaitingMe: false,
    });
    expect(row("u1", { by: "u1", received: noon(22) })?.note).toBe(
      "12월 22일 · 내가 받았어요",
    );
    expect(row("u2", { by: "u3" })?.note).toBe(
      "12월 22일 · 민지가 적었어요 · 확인 전",
    );
  });

  it("쓴 돈이 없어도 보낸 돈은 정산에 든다. 나간 사람도 이름을 적는다", () => {
    const ledger = buildLedger([], people, "u2", trip, [
      payment({ from: "u4", id: "u4:u1:1", by: "u4" }),
    ]);
    expect(ledger.total).toBe("0원");
    expect(ledger.transfers).toMatchObject([
      { from: "지민", to: "나간 서연", amount: "12,000원" },
    ]);
    expect(ledger.payments[0]?.from).toBe("나간 서연");
  });

  it("보낸 돈에 나오는 참여자 id도 모은다", () => {
    expect(
      ledgerPeople([], [payment({ from: "u8", to: "u9", by: "u7" })]),
    ).toEqual(["u8", "u9", "u7"]);
  });
});

describe("금액 칸", () => {
  it.each([
    ["1000", "1,000"],
    ["1,0000", "10,000"],
    ["0012", "12"],
    ["0", "0"],
    ["", ""],
    ["1234567", "1,234,567"],
    // 말없이 빼면 다른 금액이 되는 글자는 그대로 둔다.
    ["-5000", "-5000"],
    ["3.5", "3.5"],
    ["3만", "3만"],
  ])("%s → %s", (typed, shown) => {
    expect(typedAmount(typed)).toBe(shown);
  });

  it.each([
    ["1234.5", "1,234.5"],
    ["1234.", "1,234."],
    [".5", ".5"],
    ["1,2345.678", "12,345.678"],
    ["1.2.3", "1.2.3"],
  ])("소수 자리가 있는 통화는 %s → %s", (typed, shown) => {
    expect(typedAmount(typed, 2)).toBe(shown);
  });

  it("쉼표를 다시 넣어도 커서 뒤의 숫자 수를 지키고, 쉼표 뒤에 멈추지 않는다", () => {
    expect(amountCaret("12,345", 0)).toBe(6);
    expect(amountCaret("12,345", 1)).toBe(5);
    expect(amountCaret("12,345", 3)).toBe(2);
    expect(amountCaret("12,345", 5)).toBe(0);
  });

  it("몫을 미리 보여 준다", () => {
    expect(shareHint("12,000", 3)).toBe("한 사람에 4,000원이에요.");
    expect(shareHint("10,000", 3)).toBe("한 사람에 3,333원이나 3,334원이에요.");
    expect(shareHint("10,000", 1)).toBeNull();
    expect(shareHint("0", 3)).toBeNull();
    expect(shareHint("-5", 3)).toBeNull();
  });
});

describe("입력칸 확인", () => {
  const draft = (patch: Partial<ExpenseDraft> = {}): ExpenseDraft => ({
    ...newExpenseDraft("u2"),
    text: " 저녁 ",
    amount: "12,000",
    ...patch,
  });

  it("모두는 지금 여행에 있는 사람으로 바꿔 쓴다", () => {
    expect(checkExpenseDraft(draft({ day: "2" }), everyone)).toEqual({
      ok: true,
      fields: {
        text: "저녁",
        money: won(12_000),
        payer: "u2",
        sharers: everyone,
        day: 2,
        category: null,
      },
    });
  });

  it.each([
    "0",
    "-5,000",
    "100,000,001",
    "3.5",
    "열두",
    "99999999999999999999",
  ])("금액 %s은 막는다", (amount) => {
    expect(checkExpenseDraft(draft({ amount }), everyone)).toEqual({
      ok: false,
      errors: { amount: "1원부터 1억 원까지 숫자로 적어요." },
    });
  });

  it("1원과 1억 원은 받는다", () => {
    for (const amount of ["1", "100,000,000"]) {
      expect(checkExpenseDraft(draft({ amount }), everyone).ok).toBe(true);
    }
  });

  it("빈 칸을 모두 알린다", () => {
    const result = checkExpenseDraft(
      draft({ text: " ", amount: "", sharers: [] }),
      everyone,
    );
    expect(result.ok ? null : Object.keys(result.errors)).toEqual([
      "text",
      "amount",
      "sharers",
    ]);
  });

  it("사람이 바꾼 칸만 남긴다. 기간 밖 Day는 그대로 두면 쓰지 않는다", () => {
    const opened = expenseDraft(expense("저녁", { day: 5 }), 3);
    expect(opened).toMatchObject({ amount: "30,000", day: "" });
    const fields = (d: ExpenseDraft) => {
      const result = checkExpenseDraft(d, []);
      if (!result.ok) {
        throw new Error("틀린 초안");
      }
      return result.fields;
    };
    const changed = (patch: Partial<ExpenseDraft>) =>
      changedFields(fields(opened), fields({ ...opened, ...patch }));
    expect(changed({})).toEqual({});
    expect(changed({ sharers: ["u3", "u2", "u1"] })).toEqual({});
    expect(changed({ amount: "31,000", day: "1" })).toEqual({
      money: won(31_000),
      day: 1,
    });
    expect(changed({ category: "ticket" })).toEqual({ category: "ticket" });
  });

  it("분류는 연 줄의 값으로 채우고, 지우면 null로 쓴다(결정 0099)", () => {
    const opened = openExpense(expense("입장권", { category: "ticket" }), 3);
    expect(opened.draft.category).toBe("ticket");
    expect(opened.fields.category).toBe("ticket");
    const result = checkExpenseDraft(
      { ...opened.draft, category: null },
      everyone,
      opened,
    );
    expect(result.ok && changedFields(opened.fields, result.fields)).toEqual({
      category: null,
    });
    expect(newExpenseDraft("u1").category).toBeNull();
  });
});

describe("원이 아닌 통화 (결정 0094)", () => {
  it("줄에는 그 통화로, 아래에 원화 값을 적는다. 정산은 원화로만 한다", () => {
    const ledger = ledgerOf(
      expense("라멘", { money: yen(4_800), sharers: ["u1", "u2"] }),
      expense("택시", { amount: 10_000, payer: "u2", sharers: ["u1", "u2"] }),
      expense("기념품", { money: yen(1_000.5, 9), sharers: ["u1"] }),
    );
    expect(
      ledger.rows.map((row) => [row.expense.id, row.amount, row.won]),
    ).toEqual([
      ["기념품", "JP¥1,000.5", "9,005원"],
      ["택시", "10,000원", null],
      ["라멘", "JP¥4,800", "39,910원"],
    ]);
    // 39,910 + 10,000 + 9,005
    expect(ledger.total).toBe("58,915원");
    expect(ledger.currencies).toBe("JP¥5,800.5 · 10,000원");
    // 라멘 39,910원을 둘이 나누면 낸 지민이 19,955원, 준호가 19,955원이다.
    expect(ledger.myShare).toBe("24,955원");
    expect(ledger.transfers).toMatchObject([
      { from: "준호", to: "지민", amount: "14,955원", mine: true },
    ]);
    expect(ledger.text).toBe(
      "부산 여행 정산\n쓴 돈 58,915원 (JP¥5,800.5 · 10,000원)\n준호 → 지민 14,955원",
    );
  });

  it("원만 있으면 통화마다의 합을 적지 않는다", () => {
    expect(ledgerOf(expense("a")).currencies).toBeNull();
  });

  it("달러는 센트까지 적고, 원화로 몇 원인지 미리 보여 준다", () => {
    const dollars = (patch: Partial<ExpenseDraft>) => ({
      ...newExpenseDraft("u2", "USD"),
      text: "택시",
      amount: "12.5",
      rate: "1,344.13",
      ...patch,
    });
    expect(checkExpenseDraft(dollars({}), everyone)).toMatchObject({
      ok: true,
      fields: { money: { currency: "USD", amount: 12.5, rate: 1_344.13 } },
    });
    expect(wonHint(dollars({}))).toBe("원화로 16,802원이에요.");
    expect(checkExpenseDraft(dollars({ amount: "12.505" }), everyone)).toEqual({
      ok: false,
      errors: { amount: "소수점 아래 2자리까지 적어요." },
    });
    expect(checkExpenseDraft(dollars({ rate: "" }), everyone)).toEqual({
      ok: false,
      errors: { rate: "환율을 적어요." },
    });
    expect(checkExpenseDraft(dollars({ rate: "약 1300" }), everyone)).toEqual({
      ok: false,
      errors: { rate: "환율을 숫자로 적어요." },
    });
    expect(checkExpenseDraft(dollars({ amount: "100,000" }), everyone)).toEqual(
      {
        ok: false,
        errors: { amount: "원화로 1원부터 1억 원까지 적을 수 있어요." },
      },
    );
    expect(wonHint(dollars({ amount: "열" }))).toBeNull();
  });

  it("엔은 소수점 없이 적고, 환율은 100엔 단위로 적는다", () => {
    const draft = {
      ...newExpenseDraft("u2", "JPY"),
      text: "라멘",
      amount: "4,800",
      rate: "831.45",
    };
    expect(checkExpenseDraft(draft, everyone)).toMatchObject({
      ok: true,
      fields: { money: yen(4_800) },
    });
    expect(checkExpenseDraft({ ...draft, amount: "4800.5" }, everyone)).toEqual(
      { ok: false, errors: { amount: "소수점 없이 적어요." } },
    );
  });

  it("고칠 때 칸을 그대로 두면 돈을 쓰지 않는다", () => {
    const opened = expenseDraft(
      expense("기념품", {
        money: { currency: "USD", amount: 12.5, rate: 1_344.13 },
      }),
      3,
    );
    expect(opened).toMatchObject({
      amount: "12.50",
      currency: "USD",
      rate: "1,344.13",
    });
    const fields = (d: ExpenseDraft) => {
      const result = checkExpenseDraft(d, []);
      if (!result.ok) {
        throw new Error("틀린 초안");
      }
      return result.fields;
    };
    expect(changedFields(fields(opened), fields(opened))).toEqual({});
    expect(
      changedFields(fields(opened), fields({ ...opened, rate: "1,400" })),
    ).toEqual({ money: { currency: "USD", amount: 12.5, rate: 1_400 } });
    expect(expenseDraft(expense("라멘", { money: yen(4_800) }), 3).rate).toBe(
      "831.45",
    );
  });

  it("고칠 때는 연 줄을 기준으로 삼는다. 브라우저가 아는 소수 자리보다 긴 금액도 그대로 둔다", () => {
    // 엔은 어느 브라우저나 소수 0자리다. 문서는 통화와 상관없이 소수 3자리까지 받는다.
    const opened = openExpense(
      expense("기념품", { money: yen(4_800.5, 9), day: 5 }),
      3,
    );
    expect(opened.draft).toMatchObject({ amount: "4,800.5", day: "" });
    expect(opened.fields).toMatchObject({ money: yen(4_800.5, 9), day: null });
    const edit = (patch: Partial<ExpenseDraft>) => {
      const result = checkExpenseDraft(
        { ...opened.draft, ...patch },
        [],
        opened,
      );
      return result.ok
        ? changedFields(opened.fields, result.fields)
        : result.errors;
    };
    expect(edit({ text: "열쇠고리" })).toEqual({ text: "열쇠고리" });
    expect(edit({})).toEqual({});
    // 4,800.5 × 9 = 43,204.5
    expect(wonHint(opened.draft, opened)).toBe("원화로 43,205원이에요.");
    // 사람이 새로 친 금액은 그 통화의 자리로 본다.
    expect(edit({ amount: "4,800.7" })).toEqual({
      amount: "소수점 없이 적어요.",
    });
    expect(edit({ amount: "4,801" })).toEqual({ money: yen(4_801, 9) });
    expect(edit({ rate: "950" })).toEqual({ money: yen(4_800.5, 9.5) });
  });

  it("몫은 그 통화의 가장 작은 단위로 나눈다", () => {
    expect(shareHint("4,800", 3, "JPY")).toBe("한 사람에 JP¥1,600이에요.");
    expect(shareHint("10", 3, "USD")).toBe(
      "한 사람에 US$3.33이나 US$3.34이에요.",
    );
    expect(shareHint("10.5", 2, "USD")).toBe("한 사람에 US$5.25이에요.");
    expect(shareHint("1.5", 2, "JPY")).toBeNull();
  });

  it("마지막에 적은 같은 통화의 환율을 찾는다", () => {
    const list = [
      expense("a", { money: yen(100, 9) }),
      expense("b", { money: yen(100, 8.5) }),
      expense("c"),
    ];
    expect(lastRate(list, "JPY")).toBe(8.5);
    expect(lastRate(list, "USD")).toBeNull();
  });
});

describe("보기 권한인 사람 (결정 0103)", () => {
  const withViewer = [
    ...people,
    { id: "u5", nickname: "엄마", role: "VIEW" as const },
  ];

  it("`모두`에 넣지 않는다. role이 없으면 편집으로 센다", () => {
    expect(activePeople(withViewer)).toEqual(everyone);
    expect(
      activePeople([...people, { id: "u6", nickname: "아빠", role: "EDIT" }]),
    ).toEqual([...everyone, "u6"]);
  });

  it("고를 사람에서 빼고, 이미 그 줄에 적혀 있으면 맨 뒤에 둔다", () => {
    const labels = (keep?: string[]) =>
      personOptions(withViewer, "u2", keep).map((p) => p.label);
    expect(labels()).toEqual(["준호 (나)", "지민", "민지"]);
    expect(labels(["u5"])).toEqual(["준호 (나)", "지민", "민지", "엄마"]);
  });

  it("이미 그 사람까지 적은 줄은 그대로 셈하고 이름을 적는다", () => {
    const ledger = buildLedger(
      [expense("저녁", { amount: 40_000, sharers: ["u1", "u2", "u3", "u5"] })],
      withViewer,
      "u2",
      trip,
    );
    expect(ledger.rows[0]?.note).toBe(
      "지민이 냈어요 · 4명이 나눠요: 나, 지민, 민지, 엄마",
    );
    expect(ledger.transfers.map((t) => [t.from, t.to, t.amount])).toEqual([
      ["준호", "지민", "10,000원"],
      ["민지", "지민", "10,000원"],
      ["엄마", "지민", "10,000원"],
    ]);
  });

  it("같이 가는 사람이 모두 들면 모두 나눈다고 적는다. 보는 사람이 보기 권한이어도 같다", () => {
    const note = (meId: string) =>
      buildLedger([expense("저녁")], withViewer, meId, trip).rows[0]?.note;
    expect(note("u2")).toBe("지민이 냈어요 · 3명 모두 나눠요");
    expect(note("u5")).toBe("지민이 냈어요 · 3명 모두 나눠요");
  });

  it("`모두`로 둔 새 줄은 같이 가는 사람으로 쓴다", () => {
    const result = checkExpenseDraft(
      { ...newExpenseDraft("u2"), text: "택시", amount: "9,000" },
      activePeople(withViewer),
    );
    expect(result.ok && result.fields.sharers).toEqual(everyone);
  });
});
