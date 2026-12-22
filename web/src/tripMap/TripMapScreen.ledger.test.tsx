// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import {
  addExpense,
  deleteExpense,
  EXPENSES_MAX,
  readExpenses,
  updateExpense,
  type ExpenseFields,
} from "../collab/expenses";
import { readBudget, setBudget } from "../collab/budget";
import { won } from "../collab/money";
import {
  deletePayment,
  PAYMENTS_MAX,
  readPayments,
  recordPayment,
} from "../collab/payments";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, problem, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 공동 가계부(결정 0064, 0094)를 여행 화면에서 쓰는 흐름. 동시 편집은 collab/expenses.test.ts가 본다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};
const participants: Participant[] = [
  { id: "p-owner", nickname: "지민", color: "#2563EB", owner: true },
  { id: "p-junho", nickname: "준호", color: "#047857", owner: false },
  {
    id: "p-gone",
    nickname: "서연",
    color: "#B45309",
    owner: false,
    removed: true,
  },
];
const PEER = Symbol("peer");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup({
  doc = new Y.Doc(),
  role = "EDIT",
  mobile = false,
  status = "synced",
  onUnknown = vi.fn(() => Promise.resolve()),
  country,
  routes = {},
  people = participants,
}: {
  doc?: Y.Doc;
  role?: "EDIT" | "VIEW";
  mobile?: boolean;
  status?: ConnectionState["status"];
  onUnknown?: () => Promise<void>;
  /** 해외 여행이면 그 나라 */
  country?: string;
  routes?: Record<string, FakeReply>;
  /** 참여자 목록. 없으면 지민, 준호, 나간 서연이다 */
  people?: Participant[];
} = {}) {
  const api = fakeFetch(routes);
  vi.stubGlobal("fetch", api.fetch);
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: mobile && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const state: ConnectionState = {
    status,
    readOnly: role === "VIEW",
    localLoaded: false,
  };
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => state,
    reconnect: vi.fn(),
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const user = userEvent.setup();
  const loadMap = fakeMapLoader();
  const view = (people: Participant[]) => (
    <MemoryRouter>
      <TripMapScreen
        trip={country === undefined ? trip : { ...trip, country }}
        participants={people}
        meId="p-junho"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={state}
        owner={null}
        onUnknownParticipant={onUnknown}
        loadMap={loadMap}
      />
    </MemoryRouter>
  );
  const { rerender } = render(view(people));
  return {
    doc,
    user,
    onUnknown,
    /** 환율을 부른 횟수 */
    rateCalls: () =>
      api.calls.filter((c) => c.url.startsWith("/api/exchange-rates/")).length,
    /** 준호만 남기고 모두 내보낸다 */
    removeOthers: () =>
      rerender(
        view(participants.map((p) => ({ ...p, removed: p.id !== "p-junho" }))),
      ),
  };
}

const add = (doc: Y.Doc, id: string, patch: Partial<ExpenseFields> = {}) =>
  addExpense(
    doc,
    {
      text: id,
      money: won(24_000),
      payer: "p-owner",
      sharers: ["p-owner", "p-junho"],
      day: null,
      ...patch,
    },
    { origin: PEER, newId: () => id },
  );
const openButton = () => screen.getByRole("button", { name: "가계부" });
const panel = () => screen.getByRole("group", { name: "공동 가계부" });
const button = (name: string) => within(panel()).getByRole("button", { name });
const noButton = (name: string) =>
  expect(within(panel()).queryByRole("button", { name })).toBeNull();
const row = (name: string) =>
  within(panel()).getByRole("button", {
    name: new RegExp(`^${name} .*고치기$`),
  });
const field = (name: string) =>
  within(panel()).getByRole<HTMLInputElement>("textbox", { name });
const amount = () => field("금액");
const what = () => field("무엇에 썼나요?");
const pick = (name: string) =>
  within(panel()).getByRole<HTMLSelectElement>("combobox", { name });

describe("가계부 패널", () => {
  it("적으면 합과 내 몫과 정산이 나온다. 이어서 적게 초점과 낸 사람과 Day를 지킨다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    expect(document.activeElement).toBe(what());
    await user.type(what(), "저녁 회");
    await user.type(amount(), "24000");
    expect(amount().value).toBe("24,000");
    expect(amount().inputMode).toBe("numeric");
    // 국내 여행은 원이 처음 값이고 환율 칸이 없다.
    expect(pick("통화").value).toBe("KRW");
    expect(within(panel()).queryByRole("textbox", { name: "환율" })).toBeNull();
    await user.selectOptions(pick("낸 사람"), "지민");
    await user.selectOptions(pick("Day"), "Day 2");
    expect(within(panel()).getByText("한 사람에 12,000원이에요.")).toBeTruthy();
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toMatchObject([
      {
        text: "저녁 회",
        money: won(24_000),
        payer: "p-owner",
        sharers: ["p-junho", "p-owner"],
        day: 2,
      },
    ]);
    expect(document.activeElement).toBe(what());
    expect(what().value).toBe("");
    expect(pick("Day").value).toBe("2");
    expect(pick("낸 사람").value).toBe("p-owner");
    expect(within(panel()).getByText("준호 → 지민")).toBeTruthy();
    expect(within(panel()).getByText("쓴 돈").nextSibling?.textContent).toBe(
      "24,000원",
    );
    expect(within(panel()).getByText("내 몫").nextSibling?.textContent).toBe(
      "12,000원",
    );
    await user.click(
      within(
        within(panel()).getByRole("form", { name: "쓴 돈 적기" }),
      ).getByRole("button", { name: "닫기" }),
    );
    expect(document.activeElement).toBe(button("쓴 돈 적기"));
  });

  it("틀린 값은 넣지 않고 첫 칸으로 초점을 옮긴다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    await user.type(what(), "환불");
    await user.type(amount(), "-5000");
    await user.click(button("모두"));
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toEqual([]);
    expect(document.activeElement).toBe(amount());
    expect(amount().value).toBe("-5000");
    expect(amount().getAttribute("aria-invalid")).toBe("true");
    expect(
      within(panel()).getByText("1원부터 1억 원까지 숫자로 적어요."),
    ).toBeTruthy();
    expect(
      within(panel()).getByText("나눌 사람을 한 명 이상 골라요."),
    ).toBeTruthy();
    await user.clear(amount());
    await user.type(amount(), "0");
    await user.click(button("준호 (나)"));
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toEqual([]);
    await user.type(amount(), "900");
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toMatchObject([
      { money: won(900), sharers: ["p-junho"] },
    ]);
  });

  it("금액의 가운데를 고쳐도 커서가 끝으로 가지 않는다", async () => {
    const { user } = setup();
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    await user.type(amount(), "1234");
    await user.type(amount(), "99", {
      initialSelectionStart: 1,
      initialSelectionEnd: 1,
    });
    expect(amount().value).toBe("199,234");
    expect(amount().selectionStart).toBe(3);
  });

  it("바꾼 칸만 고친다. 고치는 동안 남이 바꾼 칸과 내 초안을 지킨다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "저녁"));
    await user.click(openButton());
    await user.click(row("저녁"));
    expect(document.activeElement).toBe(what());
    await user.type(what(), " 회");
    act(() => {
      updateExpense(
        doc,
        "저녁",
        { money: won(30_000), payer: "p-junho" },
        PEER,
      );
      add(doc, "커피");
    });
    expect(what().value).toBe("저녁 회");
    await user.keyboard("{Enter}");
    expect(readExpenses(doc)[0]).toMatchObject({
      text: "저녁 회",
      money: won(30_000),
      payer: "p-junho",
    });
    expect(document.activeElement).toBe(row("저녁 회"));
  });

  it("Esc는 고치기만 그만둔다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "저녁"));
    await user.click(openButton());
    await user.click(row("저녁"));
    await user.type(what(), " 회{Escape}");
    expect(readExpenses(doc)[0]?.text).toBe("저녁");
    expect(document.activeElement).toBe(row("저녁"));
  });

  it("지우면 되돌리기가 나오고, 눌러서 그 줄만 되살린다", async () => {
    const { doc, user } = setup();
    act(() => {
      add(doc, "저녁");
      add(doc, "커피");
    });
    await user.click(openButton());
    await user.click(row("저녁"));
    await user.click(button("지우기"));
    expect(readExpenses(doc).map((e) => e.id)).toEqual(["커피"]);
    expect(document.activeElement).toBe(button("되돌리기"));
    await user.click(button("되돌리기"));
    expect(readExpenses(doc).map((e) => e.id)).toEqual(["저녁", "커피"]);
    expect(document.activeElement).toBe(row("저녁"));
    noButton("되돌리기");
  });

  it("지운 뒤 다른 것을 바꾸면 되돌리기를 치운다", async () => {
    const { doc, user } = setup();
    act(() => {
      add(doc, "저녁");
      add(doc, "커피");
    });
    await user.click(openButton());
    await user.click(row("저녁"));
    await user.click(button("지우기"));
    await user.click(row("커피"));
    await user.type(amount(), "0");
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]?.won).toBe(240_000);
    noButton("되돌리기");
  });

  it("고치는 줄을 남이 지우면 폼이 닫히고 되살아나지 않는다", async () => {
    const { doc, user } = setup();
    act(() => void add(doc, "저녁"));
    await user.click(openButton());
    await user.click(row("저녁"));
    act(() => void deleteExpense(doc, "저녁", PEER));
    expect(within(panel()).queryByRole("textbox")).toBeNull();
    expect(within(panel()).getByText(/아직 적은 돈이 없어요/)).toBeTruthy();
    noButton("되돌리기");
    expect(readExpenses(doc)).toEqual([]);
  });

  it("내보낸 사람은 이미 적힌 줄에서만 고를 수 있고, 정산에 남는다", async () => {
    const { doc, user } = setup();
    act(() => {
      add(doc, "숙소", { payer: "p-gone", sharers: ["p-junho", "p-gone"] });
    });
    await user.click(openButton());
    expect(within(panel()).getByText("준호 → 나간 서연")).toBeTruthy();
    await user.click(button("쓴 돈 적기"));
    noButton("나간 서연");
    expect(pick("낸 사람").options).toHaveLength(2);
    await user.keyboard("{Escape}");
    await user.click(row("숙소"));
    expect(pick("낸 사람").value).toBe("p-gone");
    // 모두를 눌러도 나간 사람을 빼지 않는다.
    await user.click(button("모두"));
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]).toMatchObject({
      payer: "p-gone",
      sharers: ["p-gone", "p-junho", "p-owner"],
    });
  });

  it("적는 동안 고른 사람이 나가도 고른 그대로 보이고, 보이는 대로 들어간다", async () => {
    const { doc, user, removeOthers } = setup();
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    await user.type(what(), "저녁");
    await user.type(amount(), "20000");
    await user.selectOptions(pick("낸 사람"), "지민");
    await user.click(button("준호 (나)"));
    removeOthers();
    expect(pick("낸 사람").selectedOptions[0]?.textContent).toBe("나간 지민");
    expect(button("나간 지민").getAttribute("aria-pressed")).toBe("true");
    await user.click(button("준호 (나)"));
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toMatchObject([
      { payer: "p-owner", sharers: ["p-junho", "p-owner"] },
    ]);
    // 다음 줄의 모두에는 나간 사람이 없다. 낸 사람은 보이는 그대로다.
    noButton("나간 지민");
    expect(pick("낸 사람").selectedOptions[0]?.textContent).toBe("나간 지민");
  });

  it("보기 권한이면 보기와 정산 복사만 있다. 복사하지 못하면 알린다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    const { user } = setup({ doc, role: "VIEW" });
    const write = vi.fn<(text: string) => Promise<void>>(() =>
      Promise.resolve(),
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    await user.click(openButton());
    expect(within(panel()).getByText("저녁")).toBeTruthy();
    expect(
      within(panel())
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["닫기", "목록", "통계", "정산 복사"]);
    await user.click(button("정산 복사"));
    expect(write).toHaveBeenCalledWith(
      "부산 2박 3일 정산\n쓴 돈 24,000원\n준호 → 지민 12,000원",
    );
    // 알림은 클립보드 약속이 끝난 뒤에 그린다.
    expect(
      await within(panel()).findByText("정산 글을 복사했어요."),
    ).toBeTruthy();
    write.mockRejectedValueOnce(new Error("막힘"));
    await user.click(button("정산 복사"));
    expect(await within(panel()).findByText(/복사하지 못했어요/)).toBeTruthy();
  });

  it("꽉 차면 적기 단추 대신 알린다", async () => {
    const doc = new Y.Doc();
    for (let i = 0; i < EXPENSES_MAX; i += 1) {
      add(doc, `e${i}`);
    }
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(
      within(panel()).getByText(`${EXPENSES_MAX}개까지 적을 수 있어요.`),
    ).toBeTruthy();
    noButton("쓴 돈 적기");
  });

  it("적는 동안 남이 마지막 줄을 넣어도 적던 글을 지킨다", async () => {
    const doc = new Y.Doc();
    for (let i = 1; i < EXPENSES_MAX; i += 1) {
      add(doc, `e${i}`);
    }
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    await user.type(what(), "커피");
    await user.type(amount(), "5000");
    act(() => void add(doc, "last"));
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toHaveLength(EXPENSES_MAX);
    expect(what().value).toBe("커피");
    expect(within(panel()).getByText(/개까지 적을 수 있어요/)).toBeTruthy();
  });

  it("문서를 받기 전에는 비었다고 하지 않는다", async () => {
    const { user } = setup({ status: "connecting" });
    await user.click(openButton());
    expect(screen.getByText("가계부를 불러오는 중이에요.")).toBeTruthy();
  });

  it("목록에 없는 사람이 냈으면 참여자를 다시 받는다", () => {
    const { doc, onUnknown } = setup();
    act(() => void add(doc, "저녁", { payer: "p-new" }));
    expect(onUnknown).toHaveBeenCalledTimes(1);
  });

  it("적던 글이 사라지지 않게 P와 L이 패널을 바꾸지 않는다", async () => {
    const { user } = setup();
    await user.click(openButton());
    fireEvent.keyDown(document.body, { key: "p", code: "KeyP" });
    fireEvent.keyDown(document.body, { key: "l", code: "KeyL" });
    expect(panel()).toBeTruthy();
  });

  it("휴대폰에서는 준비물 바로 뒤에 있고 화면 가득 연다", async () => {
    const { user } = setup({ mobile: true });
    const toolbar = screen.getByRole("toolbar", { name: "편집" });
    expect(
      within(toolbar)
        .getAllByRole("button")
        .slice(0, 2)
        .map((b) => b.textContent),
    ).toEqual(["준비물", "가계부"]);
    await user.click(openButton());
    const layer = () =>
      document.querySelector<HTMLElement>(".trip-screen")?.dataset.layer;
    expect(layer()).toBe("screen");
    await user.click(button("닫기"));
    expect(layer()).toBe("sheet");
  });
});

describe("원이 아닌 통화 (결정 0094)", () => {
  const YEN = "GET /api/exchange-rates/JPY";
  const yenRate = { currency: "JPY", rate: 8.3145, date: "2026-12-21" };
  const rate = () => field("환율");
  const note = (text: string | RegExp) =>
    within(panel()).findByText(text, { selector: "[role=status]" });

  it("해외 여행은 그 나라 통화로 적고, 오늘 환율을 넣고, 원화로 정산한다", async () => {
    const { doc, user, rateCalls } = setup({
      country: "JP",
      routes: { [YEN]: { status: 200, body: yenRate } },
    });
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    expect(pick("통화").value).toBe("JPY");
    expect(
      await note("12월 21일 기준 환율이에요. 출처는 Frankfurter예요."),
    ).toBeTruthy();
    // 엔은 100엔에 몇 원인지로 보인다. 문서에는 1엔의 값을 쓴다.
    expect(rate().value).toBe("831.45");
    await user.type(what(), "라멘");
    await user.type(amount(), "4800");
    expect(amount().value).toBe("4,800");
    expect(within(panel()).getByText("원화로 39,910원이에요.")).toBeTruthy();
    expect(within(panel()).getByText("한 사람에 JP¥2,400이에요.")).toBeTruthy();
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toMatchObject([
      {
        text: "라멘",
        money: { currency: "JPY", amount: 4_800, rate: 8.3145 },
        won: 39_910,
      },
    ]);
    expect(within(panel()).getByText("라멘 JP¥4,800 넣었어요.")).toBeTruthy();
    // 이어서 적을 때 통화와 환율이 남는다. 한 시간 안이라 다시 부르지 않는다.
    expect(pick("통화").value).toBe("JPY");
    expect(rate().value).toBe("831.45");
    expect(rateCalls()).toBe(1);
    expect(within(panel()).getByText("JP¥4,800")).toBeTruthy();
    expect(
      within(panel()).getByText("39,910원", { selector: ".ledger-won" }),
    ).toBeTruthy();
    expect(within(panel()).getByText("쓴 돈").nextSibling?.textContent).toBe(
      "39,910원",
    );
    expect(within(panel()).getByText("원래 통화로 JP¥4,800")).toBeTruthy();
    // 정산은 원화로 나눈다. 남는 1원은 낸 사람이 맡는다.
    expect(within(panel()).getByText("내 몫").nextSibling?.textContent).toBe(
      "19,955원",
    );
  });

  it("환율을 못 받으면 이 여행에서 마지막에 쓴 환율을 넣고, 그것도 없으면 직접 적게 한다", async () => {
    const doc = new Y.Doc();
    const { user } = setup({
      doc,
      country: "JP",
      routes: { [YEN]: problem(502, "EXCHANGE_RATE_UNAVAILABLE") },
    });
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    expect(
      await note("환율을 불러오지 못했어요. 직접 적어 주세요."),
    ).toBeTruthy();
    expect(rate().value).toBe("");
    await user.type(what(), "라멘");
    await user.type(amount(), "1000");
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toEqual([]);
    expect(document.activeElement).toBe(rate());
    expect(within(panel()).getByText("환율을 적어요.")).toBeTruthy();
    await user.type(rate(), "900");
    expect(within(panel()).getByText("원화로 9,000원이에요.")).toBeTruthy();
    await user.click(button("넣기"));
    expect(readExpenses(doc)[0]?.money).toEqual({
      currency: "JPY",
      amount: 1_000,
      rate: 9,
    });
    await user.click(
      within(
        within(panel()).getByRole("form", { name: "쓴 돈 적기" }),
      ).getByRole("button", { name: "닫기" }),
    );
    // 다시 열면 실패를 두지 않고 다시 부른다. 또 실패하면 방금 쓴 환율을 넣는다.
    await user.click(button("쓴 돈 적기"));
    expect(
      await note(
        "환율을 불러오지 못해 이 여행에서 마지막에 쓴 환율을 넣었어요.",
      ),
    ).toBeTruthy();
    expect(rate().value).toBe("900");
  });

  it("사람이 환율을 고친 뒤 늦게 온 환율은 덮지 않는다", async () => {
    let answer: (reply: { status: number; body: unknown }) => void = () =>
      undefined;
    const { user } = setup({
      country: "JP",
      routes: {
        [YEN]: () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      },
    });
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    expect(await note("환율을 불러오는 중이에요.")).toBeTruthy();
    await user.type(rate(), "850");
    await act(async () => {
      answer({ status: 200, body: yenRate });
      await Promise.resolve();
    });
    expect(rate().value).toBe("850");
  });

  it("줄을 고칠 때는 다시 부르지 않는다. 통화를 바꾸면 부르고, 돌아오면 그 줄의 환율이다", async () => {
    const doc = new Y.Doc();
    add(doc, "라멘", {
      money: { currency: "JPY", amount: 4_800, rate: 9 },
    });
    const { user, rateCalls } = setup({
      doc,
      routes: {
        "GET /api/exchange-rates/USD": {
          status: 200,
          body: { currency: "USD", rate: 1_400, date: "2026-12-21" },
        },
      },
    });
    await user.click(openButton());
    // 국내 여행이어도 원이 아닌 줄을 읽는다.
    expect(within(panel()).getByText("원래 통화로 JP¥4,800")).toBeTruthy();
    await user.click(row("라멘"));
    expect(pick("통화").value).toBe("JPY");
    expect(rate().value).toBe("900");
    expect(amount().value).toBe("4,800");
    expect(rateCalls()).toBe(0);
    await user.selectOptions(pick("통화"), "USD");
    expect(await note(/기준 환율이에요/)).toBeTruthy();
    expect(rate().value).toBe("1,400");
    expect(amount().inputMode).toBe("decimal");
    await user.selectOptions(pick("통화"), "JPY");
    expect(rate().value).toBe("900");
    await user.selectOptions(pick("통화"), "KRW");
    expect(within(panel()).queryByRole("textbox", { name: "환율" })).toBeNull();
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]?.money).toEqual(won(4_800));
  });

  it("브라우저가 아는 소수 자리보다 긴 금액도 그대로 두고, 남이 바꾼 칸을 덮지 않는다", async () => {
    // 엔은 어느 브라우저나 소수 0자리다. 다른 기기는 소수 3자리까지 적을 수 있다.
    const yen = { currency: "JPY", amount: 4_800.5, rate: 9 };
    const doc = new Y.Doc();
    add(doc, "기념품", { money: yen });
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(row("기념품"));
    expect(amount().value).toBe("4,800.5");
    expect(
      within(panel()).getByText("원화로 43,205원이에요.", { exact: false }),
    ).toBeTruthy();
    await user.type(what(), " 세트");
    act(
      () =>
        void updateExpense(
          doc,
          "기념품",
          { payer: "p-junho", sharers: ["p-junho"] },
          PEER,
        ),
    );
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]).toMatchObject({
      text: "기념품 세트",
      money: yen,
      payer: "p-junho",
      sharers: ["p-junho"],
    });
  });
});

describe("가계부 예산과 통계 (결정 0099)", () => {
  const budgetBox = () =>
    within(panel()).getByRole("region", { name: /^예산/ });

  it("예산을 정하고, 남은 돈을 보고, 한 사람당으로 바꾸고, 지운다. 닫으면 연 단추로 초점이 간다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁", { money: won(300_000) });
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("예산 정하기"));
    const input = field("예산");
    expect(document.activeElement).toBe(input);
    expect(input.inputMode).toBe("numeric");
    await user.click(button("저장"));
    expect(within(panel()).getByText("예산을 적어요.")).toBeTruthy();
    expect(readBudget(doc)).toBeNull();
    await user.type(input, "1000000");
    expect(input.value).toBe("1,000,000");
    await user.click(button("저장"));
    expect(readBudget(doc)).toEqual({ amount: 1_000_000, per: "trip" });
    expect(document.activeElement).toBe(button("예산 고치기"));
    expect(
      within(budgetBox()).getByText("예산 1,000,000원 중 300,000원 썼어요."),
    ).toBeTruthy();
    expect(within(budgetBox()).getByText("700,000원 남았어요.")).toBeTruthy();

    await user.click(button("예산 고치기"));
    expect(field("예산").value).toBe("1,000,000");
    await user.click(button("한 사람당"));
    await user.clear(field("예산"));
    await user.type(field("예산"), "100000");
    await user.click(button("저장"));
    expect(readBudget(doc)).toEqual({ amount: 100_000, per: "person" });
    // 저녁은 지민과 준호가 150,000원씩 나눈다.
    expect(
      within(budgetBox()).getByText(
        "한 사람 예산 100,000원 중 내 몫은 150,000원이에요.",
      ),
    ).toBeTruthy();
    expect(within(budgetBox()).getByText("50,000원 넘었어요.")).toBeTruthy();
    expect(
      within(budgetBox()).getByText("예산을 넘은 사람: 지민"),
    ).toBeTruthy();

    await user.click(button("예산 고치기"));
    await user.click(button("예산 지우기"));
    expect(readBudget(doc)).toBeNull();
    expect(document.activeElement).toBe(button("예산 정하기"));
  });

  it("Esc와 취소는 쓰지 않고 닫는다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    await user.click(button("예산 정하기"));
    await user.type(field("예산"), "5000");
    await user.keyboard("{Escape}");
    expect(readBudget(doc)).toBeNull();
    expect(document.activeElement).toBe(button("예산 정하기"));
    await user.click(button("예산 정하기"));
    await user.click(button("취소"));
    expect(readBudget(doc)).toBeNull();
    // 가계부 패널은 열려 있다.
    expect(panel()).toBeTruthy();
  });

  it("폼을 연 뒤 남이 예산을 바꾸면 알리고, 그대로 저장해도 남의 예산을 덮지 않는다", async () => {
    const doc = new Y.Doc();
    act(() => void setBudget(doc, { amount: 1_200_000, per: "trip" }, PEER));
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("예산 고치기"));
    act(() => void setBudget(doc, { amount: 300_000, per: "person" }, PEER));
    expect(
      within(panel())
        .getByText(
          "폼을 연 뒤 다른 사람이 예산을 바꿨어요. 지금은 한 사람당 300,000원이에요.",
        )
        .getAttribute("role"),
    ).toBe("status");
    await user.click(button("저장"));
    expect(readBudget(doc)).toEqual({ amount: 300_000, per: "person" });

    // 사람이 고친 값은 쓴다.
    await user.click(button("예산 고치기"));
    act(() => void setBudget(doc, { amount: 500_000, per: "person" }, PEER));
    await user.clear(field("예산"));
    await user.type(field("예산"), "400000");
    await user.click(button("저장"));
    expect(readBudget(doc)).toEqual({ amount: 400_000, per: "person" });
  });

  it("남이 정한 예산과 남이 적은 돈이 바로 보인다. 넘으면 넘은 돈을 적는다", async () => {
    const doc = new Y.Doc();
    const { user } = setup({ doc });
    await user.click(openButton());
    act(() => void setBudget(doc, { amount: 20_000, per: "trip" }, PEER));
    expect(
      within(budgetBox()).getByText("예산 20,000원 중 0원 썼어요."),
    ).toBeTruthy();
    act(() => void add(doc, "택시"));
    expect(within(budgetBox()).getByText("4,000원 넘었어요.")).toBeTruthy();
    expect(budgetBox().closest(".ledger-budget")?.className).toContain("over");
  });

  it("보기 권한은 예산을 볼 수만 있다", async () => {
    const doc = new Y.Doc();
    const { user } = setup({ doc, role: "VIEW" });
    await user.click(openButton());
    noButton("예산 정하기");
    act(() => void setBudget(doc, { amount: 50_000, per: "trip" }, PEER));
    expect(within(budgetBox()).getByText("50,000원 남았어요.")).toBeTruthy();
    noButton("예산 고치기");
  });

  it("분류를 골라 적고, 고칠 때 바꾸거나 뺀다. 이어서 적으면 분류는 비운다", async () => {
    const { doc, user } = setup();
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    await user.type(what(), "입장권");
    await user.type(amount(), "18000");
    await user.click(button("입장료"));
    expect(button("입장료").getAttribute("aria-pressed")).toBe("true");
    await user.click(button("넣기"));
    expect(readExpenses(doc)[0]?.category).toBe("ticket");
    expect(button("입장료").getAttribute("aria-pressed")).toBe("false");
    await user.click(
      within(
        within(panel()).getByRole("form", { name: "쓴 돈 적기" }),
      ).getByRole("button", { name: "닫기" }),
    );
    expect(within(panel()).getByText(/^입장료 · /)).toBeTruthy();
    await user.click(row("입장권"));
    expect(button("입장료").getAttribute("aria-pressed")).toBe("true");
    // 고치는 동안 남이 금액을 바꿔도 분류만 쓴다.
    const id = readExpenses(doc)[0]!.id;
    act(() => void updateExpense(doc, id, { money: won(20_000) }, PEER));
    await user.click(button("식비"));
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]).toMatchObject({
      category: "food",
      money: won(20_000),
    });
    await user.click(row("입장권"));
    await user.click(button("식비"));
    await user.click(button("저장"));
    expect(readExpenses(doc)[0]?.category).toBeNull();
  });

  it("통계로 바꾸면 분류별, Day별, 사람별 합을 원화로 보여 준다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁", { category: "food", day: 1, money: won(60_000) });
    add(doc, "라멘", {
      category: "food",
      day: 2,
      money: { currency: "JPY", amount: 1_000, rate: 9 },
      payer: "p-junho",
    });
    add(doc, "기념품", { money: won(1_000), sharers: ["p-junho"] });
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(button("목록").getAttribute("aria-pressed")).toBe("true");
    await user.click(button("통계"));
    expect(button("통계").getAttribute("aria-pressed")).toBe("true");
    expect(within(panel()).queryByRole("list", { name: "쓴 돈" })).toBeNull();
    const section = (name: string) =>
      within(panel()).getByRole("region", { name });
    const lines = (name: string) =>
      within(section(name))
        .getAllByRole("listitem")
        .map((item) => item.textContent);
    expect(lines("분류별")).toEqual([
      "식비69,000원99% · 2건",
      "분류 없음1,000원1% · 1건",
    ]);
    expect(lines("Day별")).toEqual([
      "Day 1 · 3월 14일(토)60,000원86% · 1건",
      "Day 2 · 3월 15일(일)9,000원13% · 1건",
      "Day 없음1,000원1% · 1건",
    ]);
    expect(lines("사람별")).toEqual([
      "준호 (나)35,500원낸 돈 9,000원",
      "지민34,500원낸 돈 61,000원",
    ]);
    await user.click(button("목록"));
    expect(within(panel()).getByRole("list", { name: "쓴 돈" })).toBeTruthy();
  });
});

describe("보기 권한인 사람 (결정 0103)", () => {
  const withViewer: Participant[] = [
    ...participants,
    {
      id: "p-mom",
      nickname: "엄마",
      color: "#DB2777",
      owner: false,
      role: "VIEW",
    },
  ];

  it("새 줄의 모두와 고르기에는 없고, 이미 적힌 줄은 손대지 않으면 그대로 둔다", async () => {
    const { doc, user } = setup({ people: withViewer });
    act(() => {
      add(doc, "숙소", {
        payer: "p-mom",
        sharers: ["p-mom", "p-junho", "p-owner"],
      });
    });
    await user.click(openButton());
    await user.click(button("쓴 돈 적기"));
    noButton("엄마");
    expect(pick("낸 사람").options).toHaveLength(2);
    await user.type(what(), "택시");
    await user.type(amount(), "9000");
    await user.click(button("넣기"));
    expect(readExpenses(doc).find((e) => e.text === "택시")).toMatchObject({
      sharers: ["p-junho", "p-owner"],
    });
    await user.keyboard("{Escape}");

    await user.click(row("숙소"));
    expect(pick("낸 사람").value).toBe("p-mom");
    expect(button("엄마")).toBeTruthy();
    const before = Y.encodeStateVector(doc);
    await user.click(button("저장"));
    // 바꾼 칸이 없으면 쓰지 않는다. 엄마 몫이 저절로 빠지지 않는다.
    expect(Y.encodeStateVector(doc)).toEqual(before);
    expect(readExpenses(doc).find((e) => e.text === "숙소")).toMatchObject({
      payer: "p-mom",
      sharers: ["p-junho", "p-mom", "p-owner"],
    });
  });
});

describe("정산대로 보낸 돈 (결정 0100)", () => {
  // 이 기기의 시간대와 상관없이 같은 날짜가 되게 낮 시각으로 짓는다.
  const noon = new Date(2026, 11, 22, 12).getTime();
  /** 남이 적은 보낸 돈 */
  const peerPays = (
    doc: Y.Doc,
    from: string,
    to: string,
    amount: number,
    by = from,
  ) =>
    recordPayment(
      doc,
      { from, to, won: amount },
      { origin: PEER, participantId: by, now: () => noon },
    );
  const settlement = () =>
    within(panel()).getByRole("region", { name: "정산" });
  const sent = () => within(panel()).getByRole("list", { name: "보낸 돈" });

  it("정산 줄의 보냈어요로 적으면 정산에서 빠지고 쓴 돈과 몫은 그대로다. 되돌릴 수 있다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("준호가 지민에게 12,000원 보냈어요"));
    expect(readPayments(doc)).toMatchObject([
      { from: "p-junho", to: "p-owner", won: 12_000, by: "p-junho" },
    ]);
    expect(readPayments(doc)[0]?.received).toBeNull();
    expect(within(settlement()).getByText("정산을 다 마쳤어요.")).toBeTruthy();
    expect(
      within(panel()).getByText("준호 → 지민 12,000원 보냈다고 적었어요."),
    ).toBeTruthy();
    expect(within(sent()).getByText(/내가 적었어요 · 확인 전$/)).toBeTruthy();
    expect(within(panel()).getByText("쓴 돈").nextSibling?.textContent).toBe(
      "24,000원",
    );
    expect(within(panel()).getByText("내 몫").nextSibling?.textContent).toBe(
      "12,000원",
    );
    expect(document.activeElement).toBe(button("되돌리기"));
    await user.click(button("되돌리기"));
    expect(readPayments(doc)).toEqual([]);
    expect(document.activeElement).toBe(
      button("준호가 지민에게 12,000원 보냈어요"),
    );
    noButton("되돌리기");
  });

  it("받는 사람이 나면 받았어요다. 받았다고 적은 것으로 쓴다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁", { payer: "p-junho" });
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("지민에게서 12,000원 받았어요"));
    expect(readPayments(doc)).toMatchObject([
      { from: "p-owner", to: "p-junho", by: "p-junho" },
    ]);
    expect(readPayments(doc)[0]?.received).not.toBeNull();
    expect(within(sent()).getByText(/내가 받았어요$/)).toBeTruthy();
    expect(
      within(panel()).getByText("지민 → 준호 12,000원 받았다고 적었어요."),
    ).toBeTruthy();
  });

  it("남이 보냈다고 적으면 받은 내가 받았어요나 안 받았어요를 누른다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁", { payer: "p-junho" });
    peerPays(doc, "p-owner", "p-junho", 12_000);
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(within(settlement()).getByText("정산을 다 마쳤어요.")).toBeTruthy();
    expect(
      within(sent()).getByText("12월 22일 · 지민이 적었어요 · 확인 전"),
    ).toBeTruthy();

    // 안 받았으면 지운다. 정산 줄이 돌아오고 되돌릴 수 있다.
    await user.click(button("지민에게서 12,000원 안 받았어요"));
    expect(readPayments(doc)).toEqual([]);
    expect(
      within(panel()).getByText("“지민 → 준호 12,000원” 지웠어요."),
    ).toBeTruthy();
    expect(button("지민에게서 12,000원 받았어요")).toBeTruthy();
    expect(document.activeElement).toBe(button("되돌리기"));
    await user.click(button("되돌리기"));
    expect(readPayments(doc)).toHaveLength(1);

    await user.click(button("지민에게서 12,000원 받았어요"));
    expect(readPayments(doc)[0]?.received).not.toBeNull();
    expect(
      within(sent()).getByText("12월 22일 · 지민이 적었어요 · 받았어요"),
    ).toBeTruthy();
    expect(document.activeElement?.getAttribute("data-payment-row")).toBe(
      readPayments(doc)[0]?.id,
    );
    noButton("지민에게서 12,000원 받았어요");
    expect(button("지민이 준호에게 12,000원 보낸 기록 지우기")).toBeTruthy();
  });

  it("보낸 뒤 남이 쓴 돈을 더하면 남은 돈만 정산에 나오고 보낸 돈은 그대로다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    peerPays(doc, "p-junho", "p-owner", 12_000, "p-owner");
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(within(sent()).getByText(/지민이 받았어요$/)).toBeTruthy();
    act(() => void add(doc, "커피", { money: won(10_000) }));
    expect(
      button("준호가 지민에게 5,000원 보냈어요").closest("li")?.textContent,
    ).toContain("5,000원");
    expect(within(sent()).getByText("12,000원")).toBeTruthy();
  });

  it("보낸 돈은 예산의 몫과 통계에 넣지 않는다. 정산에서만 빠진다(결정 0099, 0100)", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    setBudget(doc, { amount: 10_000, per: "person" }, PEER);
    peerPays(doc, "p-junho", "p-owner", 12_000);
    const { user } = setup({ doc });
    await user.click(openButton());
    const budgetBox = within(panel()).getByRole("region", { name: /^예산/ });
    expect(
      within(budgetBox).getByText(
        "한 사람 예산 10,000원 중 내 몫은 12,000원이에요.",
      ),
    ).toBeTruthy();
    expect(within(budgetBox).getByText("2,000원 넘었어요.")).toBeTruthy();
    expect(within(settlement()).getByText("정산을 다 마쳤어요.")).toBeTruthy();

    await user.click(button("통계"));
    expect(
      within(within(panel()).getByRole("region", { name: "사람별" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "준호 (나)12,000원낸 돈 0원2,000원 넘었어요.",
      "지민12,000원낸 돈 24,000원2,000원 넘었어요.",
    ]);
    // 통계를 보는 동안은 정산과 보낸 돈을 감춘다.
    expect(within(panel()).queryByRole("region", { name: "정산" })).toBeNull();
  });

  it("남이 지운 기록의 되돌리기는 치운다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    const { user } = setup({ doc });
    await user.click(openButton());
    await user.click(button("준호가 지민에게 12,000원 보냈어요"));
    expect(button("되돌리기")).toBeTruthy();
    act(() => void deletePayment(doc, readPayments(doc)[0]!.id, PEER));
    noButton("되돌리기");
  });

  it("쓴 돈을 모두 지워도 보낸 돈이 있으면 돌려줄 돈을 보여 준다", async () => {
    const doc = new Y.Doc();
    peerPays(doc, "p-junho", "p-owner", 12_000, "p-owner");
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(within(panel()).getByText(/아직 적은 돈이 없어요/)).toBeTruthy();
    expect(button("지민에게서 12,000원 받았어요")).toBeTruthy();

    // 마지막 보낸 돈을 지워도 되돌리기가 남는다.
    await user.click(button("준호가 지민에게 12,000원 보낸 기록 지우기"));
    expect(readPayments(doc)).toEqual([]);
    expect(
      within(panel()).getByText("“준호 → 지민 12,000원” 지웠어요."),
    ).toBeTruthy();
    expect(document.activeElement).toBe(button("되돌리기"));
    await user.click(button("되돌리기"));
    expect(readPayments(doc)).toHaveLength(1);
    noButton("되돌리기");
  });

  it("보기 권한이면 보낸 돈을 보기만 하고, 정산 글에 보낸 돈을 붙인다", async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    add(doc, "커피", { money: won(10_000) });
    peerPays(doc, "p-junho", "p-owner", 12_000);
    const { user } = setup({ doc, role: "VIEW" });
    const write = vi.fn<(text: string) => Promise<void>>(() =>
      Promise.resolve(),
    );
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    await user.click(openButton());
    expect(
      within(panel())
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["닫기", "목록", "통계", "정산 복사"]);
    await user.click(button("정산 복사"));
    expect(write).toHaveBeenCalledWith(
      "부산 2박 3일 정산\n쓴 돈 34,000원\n준호 → 지민 5,000원\n보낸 돈\n준호 → 지민 12,000원",
    );
  });

  it(`보낸 돈이 ${PAYMENTS_MAX}개면 보냈어요 대신 알린다`, async () => {
    const doc = new Y.Doc();
    add(doc, "저녁");
    for (let i = 0; i < PAYMENTS_MAX / 2; i += 1) {
      peerPays(doc, "p-x", "p-y", 1_000);
      peerPays(doc, "p-y", "p-x", 1_000);
    }
    const { user } = setup({ doc });
    await user.click(openButton());
    expect(
      within(panel()).getByText(
        `보낸 돈은 ${PAYMENTS_MAX}개까지 적을 수 있어요.`,
      ),
    ).toBeTruthy();
    noButton("준호가 지민에게 12,000원 보냈어요");
  });

  it("보낸 돈에 목록에 없는 사람이 있으면 참여자를 다시 받는다", () => {
    const { doc, onUnknown } = setup();
    act(() => void peerPays(doc, "p-new", "p-owner", 1_000));
    expect(onUnknown).toHaveBeenCalledTimes(1);
  });
});
