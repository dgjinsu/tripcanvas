// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import { confirmLodging } from "../collab/lodging";
import {
  createDroppedPin,
  readPin,
  renamePin,
  setPinCategory,
} from "../collab/pins";
import { confirmPin, moveStop, unconfirmPin } from "../collab/route";
import { readDayStarts, setDayStart, setPinStay } from "../collab/schedule";
import { tripMaps } from "../collab/tripDoc";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 하루 시간표(결정 0058)
const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "busan",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const REMOTE = "remote";
const ctx = { participantId: "p-me", origin: REMOTE };

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** 위도 0.01도마다 대중교통 10분이다 */
const spot = (n: number) => ({ lat: 35 + n / 100, lng: 129 });
function travelRoutes(): Record<string, FakeReply> {
  const routes: Record<string, FakeReply> = {};
  for (let from = 0; from < 4; from++) {
    for (let to = 0; to < 4; to++) {
      const query = new URLSearchParams({
        mode: "transit",
        fromLat: String(spot(from).lat),
        fromLng: "129",
        toLat: String(spot(to).lat),
        toLng: "129",
      });
      routes[`GET /api/places/travel-time?${query}`] = {
        status: 200,
        body: {
          status: "OK",
          seconds: Math.abs(from - to) * 600,
          meters: 100,
          transfers: 0,
        },
      };
    }
  }
  return routes;
}

function addPin(doc: Y.Doc, name: string, n: number, day = 1) {
  const id = createDroppedPin(doc, { position: spot(n) }, ctx);
  renamePin(doc, id, name, REMOTE);
  confirmPin(doc, id, day, ctx);
  return id;
}

function addLodging(doc: Y.Doc, n: number, nights: number[]) {
  const id = addPin(doc, "바다 숙소", n);
  setPinCategory(doc, id, "lodging", REMOTE);
  confirmLodging(doc, id, nights, ctx);
  return id;
}

async function open(
  fill: (doc: Y.Doc) => void,
  {
    phone = false,
    touch = phone,
    role = "EDIT",
    now = Date.parse("2027-01-01T12:00:00+09:00"),
  }: {
    phone?: boolean;
    touch?: boolean;
    role?: "EDIT" | "VIEW";
    now?: number;
  } = {},
) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches:
      (phone && query === MOBILE_QUERY) ||
      (touch && query === "(pointer: coarse)"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const api = fakeFetch(travelRoutes());
  vi.stubGlobal("fetch", api.fetch);
  const doc = new Y.Doc();
  fill(doc);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  const readClock = () => now;
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={[
          { id: "p-me", nickname: "나", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        now={readClock}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  const travelCalls = () =>
    api.calls.filter((call) => call.url.includes("travel-time")).length;
  return { doc, travelCalls };
}

const route = (day = 1) =>
  screen.getByRole("list", { name: `Day ${day} 동선` });
const rowOf = (name: string) =>
  within(route())
    .getAllByRole("listitem")
    .find((item) => item.textContent?.includes(name))?.textContent ?? "";
const startField = () => screen.getByLabelText<HTMLInputElement>("시작 시각");
const undo = () => fireEvent.keyDown(window, { key: "z", ctrlKey: true });

describe("하루 시간표", () => {
  it("적은 것이 없는 옛 여행은 동선 글이 그대로다", async () => {
    await open((doc) => {
      addPin(doc, "가", 0);
      addPin(doc, "나", 1);
    });
    expect(rowOf("가")).toBe("1가");
    expect(startField().value).toBe("");
    expect(screen.queryByText(/빨라도|빼고 셌어요|머무는 시간/)).toBeNull();
  });

  it("시작 시각을 적으면 도착과 출발이 나오고, 되돌리기 한 번에 사라진다", async () => {
    const { doc, travelCalls } = await open((doc) => {
      setPinStay(doc, addPin(doc, "가", 0), 90, REMOTE);
      addPin(doc, "나", 1);
    });
    expect(rowOf("가")).toContain("1시간 30분 머물러요");
    fireEvent.change(startField(), { target: { value: "10:00" } });
    expect(readDayStarts(doc, 3).size).toBe(0);
    fireEvent.blur(startField());
    expect(readDayStarts(doc, 3).get(1)).toBe(600);
    expect(rowOf("가")).toContain("10:00 도착 · 1시간 30분 · 11:30 출발");
    expect(rowOf("나")).toContain("빨라도 11:30 도착 · 시간 안 적음");
    expect(screen.getByText("10:00부터 빨라도 11:30까지")).toBeTruthy();
    expect(
      screen.getByText("이동 시간 1구간, 머무는 시간 1곳을 빼고 셌어요."),
    ).toBeTruthy();
    expect(travelCalls()).toBe(0);

    undo();
    expect(readDayStarts(doc, 3).size).toBe(0);
    expect(rowOf("가")).not.toContain("도착");
  });

  it("키보드로 치는 기기는 칸을 벗어나야 쓴다. 중간 값을 쓰지 않는다", async () => {
    const { doc } = await open((doc) => addPin(doc, "가", 0));
    vi.useFakeTimers();
    fireEvent.change(startField(), { target: { value: "10:30" } });
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(readDayStarts(doc, 3).size).toBe(0);
    fireEvent.blur(startField());
    expect(readDayStarts(doc, 3).get(1)).toBe(630);
  });

  it("시만 친 사이 남이 시각을 적어도 내 칸에 섞이지 않는다", async () => {
    const { doc } = await open((doc) => addPin(doc, "가", 0));
    // jsdom은 조각 입력을 흉내 내지 못한다. 브라우저가 주는 badInput만 바꿔 끼운다.
    Object.defineProperty(startField(), "validity", {
      value: { badInput: true },
    });
    fireEvent.keyUp(startField(), { key: "9" });
    act(() => setDayStart(doc, 1, 660, REMOTE));
    expect(startField().value).toBe("");
    fireEvent.blur(startField());
    expect(startField().value).toBe("11:00");
    expect(readDayStarts(doc, 3).get(1)).toBe(660);
  });

  it("손가락으로 고르면 칸에 머물러도 잠시 뒤 한 번 쓴다. 그 뒤 남이 고친 값을 덮지 않는다", async () => {
    const { doc } = await open((doc) => addPin(doc, "가", 0), { touch: true });
    vi.useFakeTimers();
    const updates = vi.fn();
    doc.on("update", updates);
    fireEvent.change(startField(), { target: { value: "01:00" } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.change(startField(), { target: { value: "10:00" } });
    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(updates).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(updates).toHaveBeenCalledTimes(1);
    expect(readDayStarts(doc, 3).get(1)).toBe(600);

    act(() => setDayStart(doc, 1, 660, REMOTE));
    expect(startField().value).toBe("11:00");
    fireEvent.blur(startField());
    expect(readDayStarts(doc, 3).get(1)).toBe(660);
  });

  it("비우면 지우고, Escape는 쓰지 않는다", async () => {
    const { doc } = await open((doc) => {
      addPin(doc, "가", 0);
      setDayStart(doc, 1, 600, REMOTE);
    });
    fireEvent.change(startField(), { target: { value: "12:00" } });
    fireEvent.keyDown(startField(), { key: "Escape" });
    fireEvent.blur(startField());
    expect(readDayStarts(doc, 3).get(1)).toBe(600);
    fireEvent.change(startField(), { target: { value: "" } });
    fireEvent.keyDown(startField(), { key: "Enter" });
    expect(tripMaps(doc).dayStarts.size).toBe(0);
  });

  it("이동 시간을 보면 빨라도가 사라진다. 문서에는 아무것도 쓰지 않는다", async () => {
    const { doc, travelCalls } = await open((doc) => {
      addLodging(doc, 0, [1]);
      setPinStay(doc, addPin(doc, "가", 1), 60, REMOTE);
      setPinStay(doc, addPin(doc, "나", 3), 60, REMOTE);
      setDayStart(doc, 1, 600, REMOTE);
    });
    expect(rowOf("바다 숙소")).toContain("숙소에서 묵어요 · 빨라도 12:00 도착");
    const before = Y.encodeStateAsUpdate(doc);
    await userEvent.click(
      screen.getByRole("button", { name: "이동 시간 보기" }),
    );
    await screen.findByText("10:00부터 12:50까지");
    expect(rowOf("나")).toContain("11:20 도착 · 1시간 · 12:20 출발");
    expect(rowOf("바다 숙소")).toContain("숙소에서 묵어요 · 12:50 도착");
    expect(screen.queryByText(/빼고 셌어요/)).toBeNull();
    expect(Y.encodeStateAsUpdate(doc)).toEqual(before);
    expect(travelCalls()).toBe(2);
  });

  it("남이 순서와 시간을 고치면 바로 다시 센다", async () => {
    let ids: string[] = [];
    const { doc, travelCalls } = await open((doc) => {
      ids = [addPin(doc, "가", 0), addPin(doc, "나", 1)];
      ids.forEach((id) => setPinStay(doc, id, 60, REMOTE));
      setDayStart(doc, 1, 600, REMOTE);
    });
    act(() => {
      moveStop(doc, ids[1]!, 1, null, ids[0]!, REMOTE);
      setPinStay(doc, ids[1]!, 120, REMOTE);
    });
    expect(rowOf("나")).toContain("10:00 도착 · 2시간 · 12:00 출발");
    expect(rowOf("가")).toContain("빨라도 12:00 도착");
    expect(travelCalls()).toBe(0);
  });

  it("12시간이나 자정을 넘으면 알린다", async () => {
    await open((doc) => {
      setPinStay(doc, addPin(doc, "가", 0), 721, REMOTE);
      setDayStart(doc, 1, 780, REMOTE);
    });
    expect(
      screen.getByText("하루가 길어요. 12시간을 넘어요. 자정을 넘어요."),
    ).toBeTruthy();
    expect(screen.getByText("13:00부터 다음 날 01:01까지")).toBeTruthy();
  });

  it("핀 카드에서 머무는 시간을 고르고, 직접 적고, 지운다", async () => {
    let id = "";
    const { doc } = await open((doc) => {
      id = addPin(doc, "가", 0);
    });
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    const group = screen.getByRole("group", { name: "머무는 시간" });
    const stay = () => readPin(doc, id)?.stayMinutes;
    await userEvent.click(within(group).getByRole("button", { name: "2시간" }));
    expect(stay()).toBe(120);
    const input = within(group).getByLabelText("머무는 시간 직접 적기");
    await userEvent.clear(input);
    await userEvent.type(input, "1시간 20분{Enter}");
    expect(stay()).toBe(80);
    await userEvent.clear(input);
    await userEvent.type(input, "점심때{Enter}");
    expect(within(group).getByRole("alert")).toBeTruthy();
    expect(stay()).toBe(80);
    await userEvent.click(within(group).getByRole("button", { name: "30분" }));
    // 다시 눌러도 남는다. 남이 방금 적은 같은 값을 지우지 않게 한다.
    await userEvent.click(within(group).getByRole("button", { name: "30분" }));
    expect(stay()).toBe(30);
    await userEvent.click(
      within(group).getByRole("button", { name: "머무는 시간 지우기" }),
    );
    expect(stay()).toBeUndefined();

    act(() => {
      unconfirmPin(doc, id, REMOTE);
    });
    expect(screen.queryByRole("group", { name: "머무는 시간" })).toBeNull();
  });

  it("보기 권한은 값만 보고 고치는 칸이 없다", async () => {
    await open(
      (doc) => {
        setPinStay(doc, addPin(doc, "가", 0), 60, REMOTE);
        setDayStart(doc, 1, 600, REMOTE);
      },
      { role: "VIEW" },
    );
    expect(screen.queryByLabelText("시작 시각")).toBeNull();
    expect(rowOf("가")).toContain("10:00 도착 · 1시간 · 11:00 출발");
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    expect(screen.queryByLabelText("머무는 시간 직접 적기")).toBeNull();
    expect(screen.getByText("머무는 시간")).toBeTruthy();
  });

  it("갈 곳이 없는 Day에는 칸을 두지 않는다", async () => {
    await open((doc) => addPin(doc, "가", 0, 2));
    expect(screen.queryByLabelText("시작 시각")).toBeNull();
  });

  it("휴대폰 전체 일정에서도 시작 시각을 적는다", async () => {
    const { doc } = await open((doc) => addPin(doc, "가", 0), { phone: true });
    fireEvent.change(startField(), { target: { value: "09:30" } });
    fireEvent.blur(startField());
    expect(readDayStarts(doc, 3).get(1)).toBe(570);
  });

  it("오늘 모드는 계획 시각을 보여 주기만 한다", async () => {
    const { travelCalls } = await open(
      (doc) => {
        addLodging(doc, 0, [1, 2]);
        setPinStay(doc, addPin(doc, "가", 1, 2), 60, REMOTE);
        setDayStart(doc, 2, 600, REMOTE);
      },
      { phone: true, now: Date.parse("2027-03-15T12:00:00+09:00") },
    );
    const card = screen.getByRole("group", { name: "다음 장소" });
    expect(card.textContent).toContain("다음 장소 · 계획 빨라도 10:00 도착");
    const list = screen.getByRole("list", { name: "오늘 동선" });
    expect(list.textContent).toContain("숙소에서 출발 · 10:00 출발");
    expect(list.textContent).toContain("숙소에서 묵어요 · 빨라도 11:00 도착");
    expect(screen.queryByLabelText("시작 시각")).toBeNull();
    expect(travelCalls()).toBe(0);

    await userEvent.click(
      within(card).getByRole("button", { name: "이동 시간 보기" }),
    );
    await waitFor(() => expect(card.textContent).toContain("계획 10:10 도착"));
    expect(list.textContent).toContain("빨라도 11:10 도착");
    expect(travelCalls()).toBe(1);
  });

  it("보드는 시작 시각과 머무는 시간 합만 적는다", async () => {
    await open((doc) => {
      setPinStay(doc, addPin(doc, "가", 0), 90, REMOTE);
      addPin(doc, "나", 1);
      setDayStart(doc, 1, 600, REMOTE);
    });
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    const column = screen.getByRole("region", { name: "Day 1" });
    expect(column.textContent).toContain(
      "10:00 시작 · 머무는 시간 합 1시간 30분(1곳 빼고)",
    );
    expect(column.textContent).not.toMatch(/도착|빨라도/);
  });
});
