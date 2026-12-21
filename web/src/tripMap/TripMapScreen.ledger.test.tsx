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
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 공동 가계부(결정 0064)를 여행 화면에서 쓰는 흐름. 동시 편집은 collab/expenses.test.ts가 본다.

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
}: {
  doc?: Y.Doc;
  role?: "EDIT" | "VIEW";
  mobile?: boolean;
  status?: ConnectionState["status"];
  onUnknown?: () => Promise<void>;
} = {}) {
  vi.stubGlobal("fetch", fakeFetch({}).fetch);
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
        trip={trip}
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
  const { rerender } = render(view(participants));
  return {
    doc,
    user,
    onUnknown,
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
      amount: 24_000,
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
    await user.selectOptions(pick("낸 사람"), "지민");
    await user.selectOptions(pick("Day"), "Day 2");
    expect(within(panel()).getByText("한 사람에 12,000원이에요.")).toBeTruthy();
    await user.click(button("넣기"));
    expect(readExpenses(doc)).toMatchObject([
      {
        text: "저녁 회",
        amount: 24_000,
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
      { amount: 900, sharers: ["p-junho"] },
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
      updateExpense(doc, "저녁", { amount: 30_000, payer: "p-junho" }, PEER);
      add(doc, "커피");
    });
    expect(what().value).toBe("저녁 회");
    await user.keyboard("{Enter}");
    expect(readExpenses(doc)[0]).toMatchObject({
      text: "저녁 회",
      amount: 30_000,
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
    expect(readExpenses(doc)[0]?.amount).toBe(240_000);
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
    ).toEqual(["닫기", "정산 복사"]);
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
