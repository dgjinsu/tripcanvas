// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import {
  createDroppedPin,
  deletePin,
  readPins,
  renamePin,
} from "../collab/pins";
import { confirmPin } from "../collab/route";
import { readVotes, vote } from "../collab/votes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { setSingleKeys } from "./shortcutSetting";
import { TripMapScreen } from "./TripMapScreen";
import { useShortcuts } from "./useShortcuts";

// 데스크톱 단축키(결정 0057). 글자를 찾는 규칙은 keyChar.test.ts와 shortcuts.test.ts에서 본다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "busan",
};
const participants: Participant[] = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
];
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const awarenessGroups: Awareness[][] = [];
const byOwner = { participantId: "p-owner", origin: "remote" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setSingleKeys(true);
  for (const group of awarenessGroups.splice(0)) {
    destroyAwareness(...group);
  }
});

/** 이름이 "시장"인 직접 핀이 하나 있는 여행 */
async function openTrip(role: "EDIT" | "VIEW" = "EDIT") {
  const doc = new Y.Doc();
  const pinId = createDroppedPin(
    doc,
    { position: { lat: 35.2, lng: 129.1 } },
    byOwner,
  );
  renamePin(doc, pinId, "시장", "remote");
  const api = fakeFetch({
    "GET /api/places/address?lat=35.2&lng=129.1": {
      status: 200,
      body: { address: "부산 해운대구 우동", roadAddress: null },
    },
  });
  vi.stubGlobal("fetch", api.fetch);
  const group = createAwarenessGroup(1);
  awarenessGroups.push(group);
  const connection: TripConnection = {
    doc,
    awareness: group[0]!,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={participants}
        meId="p-minji"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        onSaveTrip={() => Promise.resolve()}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  const openCard = () =>
    act(() =>
      document.querySelector<HTMLElement>(`[data-pin-id="${pinId}"]`)!.click(),
    );
  const voters = () =>
    (readVotes(doc).get(pinId) ?? []).map((v) => v.participantId);
  return { doc, pinId, openCard, voters };
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
const group = (name: string) => screen.queryByRole("group", { name });
const selectedTab = () =>
  screen.getByRole("tab", { selected: true }).textContent;
const searchInput = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: "장소 검색" });

describe("데스크톱 단축키", () => {
  it("S는 검색칸으로 간다. 보드 보기였으면 지도 보기로 바꾼다", async () => {
    await openTrip();
    press("b");
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
    // 막지 않으면 누른 글자가 검색칸에 들어간다.
    expect(press("s")).toBe(false);
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    expect(document.activeElement).toBe(searchInput());

    // 검색칸에서는 글자다.
    await userEvent.keyboard("blp");
    expect(searchInput().value).toBe("blp");
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    expect(group("숙소 비교")).toBeNull();
  });

  it("P와 L은 패널을 열기만 하고, 닫기는 Esc다", async () => {
    await openTrip();
    press("p");
    const box = within(group("붙여넣기")!).getByRole<HTMLTextAreaElement>(
      "textbox",
    );
    fireEvent.change(box, { target: { value: "적던 글" } });
    press("p");
    expect(within(group("붙여넣기")!).getByDisplayValue("적던 글")).toBe(box);

    // 숙소 비교로 바뀌어도 적던 글이 사라진다.
    press("l");
    expect(within(group("붙여넣기")!).getByDisplayValue("적던 글")).toBe(box);
    press("Escape");

    // 준비물도 바뀌면 적던 글이 사라진다.
    fireEvent.click(screen.getByRole("button", { name: "준비물" }));
    press("p");
    press("l");
    expect(group("준비물 목록")).toBeTruthy();
    press("Escape");

    press("l");
    press("l");
    expect(group("숙소 비교")).toBeTruthy();
    press("Escape");
    expect(group("숙소 비교")).toBeNull();
  });

  it("숫자와 대괄호로 탭을 바꾼다. 없는 Day면 그대로다", async () => {
    await openTrip();
    press("2");
    expect(selectedTab()).toBe("Day 2");
    expect(screen.getByText("Day 2 동선을 보여 줘요.")).toBeTruthy();
    press("9");
    expect(selectedTab()).toBe("Day 2");
    press("]");
    press("]");
    expect(selectedTab()).toBe("후보 1");
    press("]");
    expect(selectedTab()).toBe("전체");
    press("[");
    expect(selectedTab()).toBe("후보 1");
    press("a");
    expect(selectedTab()).toBe("전체");
    expect(screen.getByText("전체 일정을 보여 줘요.")).toBeTruthy();
    press("1");
    press("0");
    expect(selectedTab()).toBe("후보 1");

    // 탭에 초점이 있었으면 고른 탭으로 초점도 옮긴다.
    screen.getByRole("tab", { selected: true }).focus();
    press("3");
    expect(document.activeElement).toBe(
      screen.getByRole("tab", { name: "Day 3" }),
    );
  });

  it("V는 카드를 연 핀에 투표하고 취소한다. 남의 표는 그대로다", async () => {
    const { doc, pinId, openCard, voters } = await openTrip();
    act(() => {
      vote(doc, pinId, "p-owner", "remote");
    });
    press("v");
    expect(voters()).toEqual(["p-owner"]);

    openCard();
    // 한글을 켜 둔 자판
    press("ㅍ", { code: "KeyV" });
    expect(voters().sort()).toEqual(["p-minji", "p-owner"]);
    expect(screen.getByText("시장에 투표했어요.")).toBeTruthy();
    press("v", { repeat: true });
    expect(voters()).toHaveLength(2);
    press("v");
    expect(voters()).toEqual(["p-owner"]);
    expect(screen.getByText("시장 투표를 취소했어요.")).toBeTruthy();
    press("z", { ctrlKey: true });
    expect(voters()).toHaveLength(2);
  });

  it("카드를 연 뒤 남이 확정하면 투표 단추가 없어지고 V도 듣지 않는다", async () => {
    const { doc, pinId, openCard, voters } = await openTrip();
    openCard();
    act(() => {
      confirmPin(doc, pinId, 1, byOwner);
    });
    press("v");
    expect(voters()).toEqual([]);
  });

  it("보기 권한이면 문서를 바꾸지 않고, 도움말에도 고치는 키가 없다", async () => {
    const { doc, openCard, voters } = await openTrip("VIEW");
    let writes = 0;
    doc.on("update", () => writes++);
    openCard();
    press("v");
    press("p");
    expect(voters()).toEqual([]);
    expect(writes).toBe(0);
    expect(group("붙여넣기")).toBeNull();
    press("?", { shiftKey: true });
    const help = screen.getByRole("dialog", { name: "단축키" });
    expect(within(help).getByText("숙소 비교 열기")).toBeTruthy();
    expect(within(help).queryByText("붙여넣기 열기")).toBeNull();
    expect(within(help).queryByText("되돌리기")).toBeNull();
  });

  it("도움말을 열어도 카드가 남고, 닫으면 초점이 돌아온다", async () => {
    const { openCard } = await openTrip();
    openCard();
    const before = document.activeElement;
    press("?", { shiftKey: true });
    expect(screen.getByRole("dialog", { name: "단축키" })).toBeTruthy();
    // 대화상자 안에서는 다른 키를 듣지 않는다.
    press("b");
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    press("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(group("핀 카드")).toBeTruthy();
    expect(document.activeElement).toBe(before);
  });

  it("도움말을 보는 사이 남이 핀을 지우면 도움말 단추로 초점이 간다", async () => {
    const { doc, pinId, openCard } = await openTrip();
    openCard();
    press("?", { shiftKey: true });
    act(() => {
      deletePin(doc, pinId, { participantId: "u1", origin: "remote" });
    });
    press("Escape");
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "단축키 보기" }),
    );
  });

  it("메모를 쓰는 중에 남이 핀을 지우면 이어 친 글자를 단축키로 듣지 않는다", async () => {
    const { doc, pinId, openCard } = await openTrip();
    openCard();
    const memo = screen.getByLabelText("한 줄 메모");
    memo.focus();
    press("a");
    act(() => {
      deletePin(doc, pinId, { participantId: "u1", origin: "remote" });
    });
    expect(memo.isConnected).toBe(false);
    press("b");
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    // 쓰기를 멈추면 다시 듣는다.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    press("b");
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
  });

  it("대화상자가 열려 있으면 뒤의 여행을 되돌리지 않는다", async () => {
    const { doc, openCard } = await openTrip();
    openCard();
    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    expect(readPins(doc)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "설정" }));
    screen.getByRole("button", { name: "닫기" }).focus();
    press("z", { ctrlKey: true });
    expect(readPins(doc)).toEqual([]);
    press("Escape");
    press("z", { ctrlKey: true });
    expect(readPins(doc)).toHaveLength(1);
  });

  it("끄면 한 글자 키와 그 툴팁만 없어지고, 단추로 다시 켠다", async () => {
    await openTrip();
    const board = screen.getByRole("button", { name: "보드 보기" });
    expect(board.title).toBe("단축키 B");
    await userEvent.click(screen.getByRole("button", { name: "단축키 보기" }));
    const toggle = () =>
      screen.getByRole("checkbox", { name: "한 글자 단축키 쓰기" });
    await userEvent.click(toggle());
    press("Escape");

    expect(board.title).toBe("");
    expect(screen.getByRole("button", { name: "되돌리기" }).title).toMatch(
      /^되돌리기 · 단축키 /,
    );
    press("?", { shiftKey: true });
    press("b");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "보드 보기" })).toBe(board);

    await userEvent.click(screen.getByRole("button", { name: "단축키 보기" }));
    await userEvent.click(toggle());
    press("Escape");
    press("b");
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
  });

  it("끄는 중에는 듣지 않는다", async () => {
    await openTrip();
    const pointer = (type: string, buttons: number) =>
      document.body.dispatchEvent(
        new PointerEvent(type, { bubbles: true, buttons }),
      );
    pointer("pointerdown", 1);
    press("b");
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    pointer("pointerup", 0);
    press("b");
    expect(screen.getByRole("button", { name: "지도 보기" })).toBeTruthy();
  });

  it("휴대폰에서는 듣지 않고 단추와 툴팁도 없다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === MOBILE_QUERY,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await openTrip();
    press("l");
    press("?", { shiftKey: true });
    expect(group("숙소 비교")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("button", { name: "단축키 보기" })).toBeNull();
    expect(screen.getByRole("button", { name: "숙소" }).title).toBe("");
  });

  it("핀 페이지를 열어 두면 초점이 밖에 있어도 듣지 않는다", () => {
    const onView = vi.fn();
    const { rerender } = renderHook(
      ({ pageOpen }) =>
        useShortcuts({
          mobile: false,
          canEdit: true,
          board: false,
          pageOpen,
          tabs: [1, 0],
          tab: 1,
          onTab: () => undefined,
          onView,
          onPaste: () => undefined,
          onLodging: () => undefined,
          onVote: null,
        }),
      { initialProps: { pageOpen: true } },
    );
    press("b");
    expect(onView).not.toHaveBeenCalled();
    rerender({ pageOpen: false });
    press("b");
    expect(onView).toHaveBeenCalledWith("board");
  });
});
