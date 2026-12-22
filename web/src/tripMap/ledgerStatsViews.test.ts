import { describe, expect, it } from "vitest";
import type { Expense } from "../collab/expenses";
import { won } from "../collab/money";
import { tripDays } from "../trip/days";
import { GONE_COLOR } from "../trip/participants";
import {
  budgetChangedNote,
  budgetDraft,
  budgetToSave,
  buildBudgetView,
  buildLedgerStats,
  checkBudgetDraft,
  leftText,
  percentText,
} from "./ledgerStatsViews";

const people = [
  { id: "u1", nickname: "지민", color: "#2563EB" },
  { id: "u2", nickname: "준호", color: "#047857" },
  { id: "u3", nickname: "민지", color: "#DB2777" },
  { id: "u4", nickname: "서연", color: GONE_COLOR, removed: true },
];
const days = tripDays("2026-03-14", "2026-03-16");

const row = (id: string, patch: Partial<Expense> = {}): Expense => ({
  id,
  text: id,
  money: won(patch.won ?? 30_000),
  won: 30_000,
  payer: "u1",
  sharers: ["u1", "u2", "u3"],
  day: null,
  category: null,
  ...patch,
});

describe("예산 글 (결정 0099)", () => {
  it("여행 전체 예산은 쓴 돈의 합과 견줘 남은 돈을 적는다", () => {
    const view = buildBudgetView(
      { amount: 1_200_000, per: "trip" },
      [row("a", { won: 647_200 })],
      people,
      "u2",
    );
    expect(view).toEqual({
      per: "여행 전체",
      fill: 647_200 / 1_200_000,
      over: false,
      used: "예산 1,200,000원 중 647,200원 썼어요.",
      left: "552,800원 남았어요.",
      overPeople: null,
    });
  });

  it("넘으면 막대를 채우고 넘은 돈을 적는다. 딱 맞으면 다 썼다고 적는다", () => {
    const over = buildBudgetView(
      { amount: 100_000, per: "trip" },
      [row("a", { won: 152_800 })],
      people,
      "u2",
    );
    expect(over).toMatchObject({
      fill: 1,
      over: true,
      left: "52,800원 넘었어요.",
    });
    expect(leftText(0)).toBe("예산을 다 썼어요.");
  });

  it("한 사람당 예산은 내 몫과 견주고, 넘은 다른 사람을 이름으로 적는다", () => {
    const expenses = [
      row("a", { won: 90_000 }),
      row("b", { won: 50_000, payer: "u3", sharers: ["u3"] }),
      row("c", { won: 40_000, payer: "u4", sharers: ["u1", "u4"] }),
    ];
    const view = buildBudgetView(
      { amount: 40_000, per: "person" },
      expenses,
      people,
      "u2",
    );
    expect(view).toEqual({
      per: "한 사람당",
      fill: 30_000 / 40_000,
      over: false,
      used: "한 사람 예산 40,000원 중 내 몫은 30,000원이에요.",
      left: "10,000원 남았어요.",
      // 지민 30,000 + 20,000, 민지 30,000 + 50,000. 서연은 20,000이라 넘지 않았다.
      overPeople: "예산을 넘은 사람: 지민, 민지",
    });
  });

  it("나만 넘었으면 넘은 사람 줄이 없다", () => {
    const view = buildBudgetView(
      { amount: 20_000, per: "person" },
      [row("a", { won: 25_000, payer: "u2", sharers: ["u2"] })],
      people,
      "u2",
    );
    expect(view).toMatchObject({
      over: true,
      left: "5,000원 넘었어요.",
      overPeople: null,
    });
  });
});

describe("통계 글 (결정 0099)", () => {
  const expenses = [
    row("저녁", { won: 90_000, category: "food", day: 1 }),
    row("택시", { won: 12_000, category: "transport", day: 2 }),
    row("점심", { won: 30_000, category: "food", day: 2 }),
    row("기념품", { won: 1_000, day: 7, payer: "u4", sharers: ["u4"] }),
  ];

  it("분류마다 금액, 비율, 건수를 적는다. 가장 큰 분류의 막대가 가득이다", () => {
    const { categories } = buildLedgerStats(expenses, people, "u2", days, null);
    expect(
      categories.map(({ label, amount, detail, fill }) => [
        label,
        amount,
        detail,
        fill,
      ]),
    ).toEqual([
      ["식비", "120,000원", "90% · 2건", 1],
      ["교통", "12,000원", "9% · 1건", 0.1],
      ["분류 없음", "1,000원", "1% · 1건", 1_000 / 120_000],
    ]);
  });

  it("Day마다 날짜와 Day 색을 붙이고, 기간 밖 Day는 Day 없음으로 센다", () => {
    const { days: rows } = buildLedgerStats(expenses, people, "u2", days, null);
    expect(
      rows.map(({ label, amount, color }) => [label, amount, color]),
    ).toEqual([
      ["Day 1 · 3월 14일(토)", "90,000원", "#2563EB"],
      ["Day 2 · 3월 15일(일)", "42,000원", "#C2410C"],
      ["Day 없음", "1,000원", null],
    ]);
  });

  it("사람마다 몫과 낸 돈을 적는다. 나를 앞에 두고, 지금 있는 사람은 0원이어도 적는다", () => {
    const stats = buildLedgerStats(
      [row("a", { won: 90_000, payer: "u3", sharers: ["u1", "u3"] })],
      people,
      "u2",
      days,
      null,
    );
    expect(
      stats.people.map(({ label, amount, detail, color, budget }) => [
        label,
        amount,
        detail,
        color,
        budget,
      ]),
    ).toEqual([
      ["준호 (나)", "0원", "낸 돈 0원", "#047857", null],
      ["지민", "45,000원", "낸 돈 0원", "#2563EB", null],
      ["민지", "45,000원", "낸 돈 90,000원", "#DB2777", null],
    ]);
  });

  it("나간 사람과 목록에 없는 사람은 돈이 있을 때 뒤에 적는다", () => {
    const stats = buildLedgerStats(expenses, people, "u2", days, null);
    expect(stats.people.map((p) => [p.label, p.color])).toEqual([
      ["준호 (나)", "#047857"],
      ["지민", "#2563EB"],
      ["민지", "#DB2777"],
      ["나간 서연", GONE_COLOR],
    ]);
    const unknown = buildLedgerStats(
      [row("a", { payer: "zz", sharers: ["zz"] })],
      people,
      "u2",
      days,
      null,
    );
    expect(unknown.people.at(-1)).toMatchObject({
      label: "알 수 없는 사람",
      color: GONE_COLOR,
    });
  });

  it("한 사람당 예산이 있으면 사람마다 남은 돈이나 넘은 돈을 적는다", () => {
    const stats = buildLedgerStats(
      [row("a", { won: 90_000 })],
      people.slice(0, 2),
      "u2",
      days,
      { amount: 40_000, per: "person" },
    );
    // 민지(u3)는 목록에 없어서 알 수 없는 사람이다.
    expect(stats.people.map((p) => [p.label, p.budget, p.over])).toEqual([
      ["준호 (나)", "10,000원 남았어요.", false],
      ["지민", "10,000원 남았어요.", false],
      ["알 수 없는 사람", "10,000원 남았어요.", false],
    ]);
    const over = buildLedgerStats(
      [row("a", { won: 90_000, sharers: ["u2"] })],
      people.slice(0, 2),
      "u2",
      days,
      { amount: 40_000, per: "person" },
    );
    expect(over.people[0]).toMatchObject({
      budget: "50,000원 넘었어요.",
      over: true,
    });
    const trip = buildLedgerStats(
      [row("a", { won: 90_000 })],
      people,
      "u2",
      days,
      { amount: 40_000, per: "trip" },
    );
    expect(trip.people.every((p) => p.budget === null)).toBe(true);
  });

  it("쓴 돈이 없으면 분류와 Day는 비고 사람은 0원이다", () => {
    const stats = buildLedgerStats([], people, "u2", days, null);
    expect(stats.categories).toEqual([]);
    expect(stats.days).toEqual([]);
    expect(stats.people.map((p) => [p.amount, p.fill])).toEqual([
      ["0원", 0],
      ["0원", 0],
      ["0원", 0],
    ]);
  });

  it("비율은 정수로 반올림하고, 0이 되면 1% 미만이다", () => {
    expect(percentText(1, 3)).toBe("33%");
    expect(percentText(1, 1_000)).toBe("1% 미만");
    expect(percentText(0, 0)).toBe("0%");
  });
});

describe("예산 폼 (결정 0099)", () => {
  it("예산이 없으면 빈 금액에 여행 전체다. 있으면 쉼표를 넣은 금액이다", () => {
    expect(budgetDraft(null)).toEqual({ amount: "", per: "trip" });
    expect(budgetDraft({ amount: 300_000, per: "person" })).toEqual({
      amount: "300,000",
      per: "person",
    });
  });

  it("1원부터 10억 원까지 받고, 비었거나 틀리면 알린다", () => {
    expect(checkBudgetDraft({ amount: "1,200,000", per: "trip" })).toEqual({
      ok: true,
      budget: { amount: 1_200_000, per: "trip" },
    });
    expect(
      checkBudgetDraft({ amount: "1,000,000,000", per: "person" }),
    ).toMatchObject({ ok: true });
    expect(checkBudgetDraft({ amount: "", per: "trip" })).toEqual({
      ok: false,
      error: "예산을 적어요.",
    });
    for (const amount of ["0", "-5,000", "1,000,000,001", "12.5", "abc"]) {
      expect(checkBudgetDraft({ amount, per: "trip" })).toEqual({
        ok: false,
        error: "1원부터 10억 원까지 숫자로 적어요.",
      });
    }
  });

  it("폼을 연 때와 같은 값이면 저장하지 않는다. 그사이 남이 바꾼 예산을 덮지 않는다", () => {
    const opened = { amount: 1_200_000, per: "trip" } as const;
    expect(budgetToSave(opened, { amount: 1_200_000, per: "trip" })).toBe(null);
    expect(budgetToSave(opened, { amount: 1_200_000, per: "person" })).toEqual({
      amount: 1_200_000,
      per: "person",
    });
    expect(budgetToSave(null, { amount: 1, per: "trip" })).toEqual({
      amount: 1,
      per: "trip",
    });
  });

  it("폼을 연 뒤 남이 예산을 바꾸거나 지우면 알린다", () => {
    const opened = { amount: 1_200_000, per: "trip" } as const;
    expect(budgetChangedNote(opened, { ...opened })).toBe(null);
    expect(budgetChangedNote(null, null)).toBe(null);
    expect(budgetChangedNote(opened, { amount: 300_000, per: "person" })).toBe(
      "폼을 연 뒤 다른 사람이 예산을 바꿨어요. 지금은 한 사람당 300,000원이에요.",
    );
    expect(budgetChangedNote(opened, null)).toBe(
      "폼을 연 뒤 다른 사람이 예산을 지웠어요.",
    );
    expect(budgetChangedNote(null, opened)).toBe(
      "폼을 연 뒤 다른 사람이 예산을 바꿨어요. 지금은 여행 전체 1,200,000원이에요.",
    );
  });
});
