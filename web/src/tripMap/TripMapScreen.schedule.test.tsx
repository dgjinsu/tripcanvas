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
import {
  readDayStarts,
  setDayStart,
  setPinArriveAt,
  setPinStay,
} from "../collab/schedule";
import { tripMaps } from "../collab/tripDoc";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 하루 시간표(결정 0058, 0061)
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
  // 이동 시간, 시작 시각, 정리 제안은 Day 탭에만 있다. 넓은 화면은 전체 탭으로 열린다(결정 0070).
  if (!phone) {
    fireEvent.click(screen.getByRole("tab", { name: "Day 1" }));
  }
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
    expect(rowOf("가")).toBe("미정1가");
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
    expect(rowOf("가")).toContain("10:00 도착1시간 30분 · 11:30 출발");
    expect(rowOf("나")).toContain("빨라도 11:30 도착");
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
    expect(rowOf("바다 숙소")).toContain("빨라도 12:00 도착숙소에서 묵어요");
    const before = Y.encodeStateAsUpdate(doc);
    await userEvent.click(
      screen.getByRole("button", { name: "이동 시간 보기" }),
    );
    await screen.findByText("10:00부터 12:50까지");
    expect(rowOf("나")).toContain("11:20 도착1시간 · 12:20 출발");
    expect(rowOf("바다 숙소")).toContain("12:50 도착숙소에서 묵어요");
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
    expect(rowOf("나")).toContain("10:00 도착2시간 · 12:00 출발");
    expect(rowOf("가")).toContain("빨라도 12:00 도착");
    expect(travelCalls()).toBe(0);
  });

  it("시각이 이름보다 앞에 있다. 새로 아는 것이 없는 시각은 되풀이하지 않는다", async () => {
    await open((doc) => {
      setPinArriveAt(doc, addPin(doc, "가", 0), 510, REMOTE);
      addPin(doc, "나", 1);
      setPinStay(doc, addPin(doc, "다", 2), 60, REMOTE);
      addPin(doc, "마", 3);
    });
    expect(rowOf("가")).toBe("08:301가방문 시각 08:30");
    expect(rowOf("나")).toBe("미정2나");
    expect(rowOf("다")).toBe("미정3다1시간 · 빨라도 09:30 출발");
    expect(rowOf("마")).toBe("09:30 빨라도4마빨라도 09:30 도착");
    // 첫 장소의 방문 시각부터 센다. 쓸모없는 시작 시각 칸을 두지 않는다.
    expect(screen.queryByLabelText("시작 시각")).toBeNull();
  });

  it("시작 시각을 치는 동안 남이 첫 장소에 방문 시각을 적어도 치던 값이 남는다", async () => {
    let id = "";
    const { doc } = await open((doc) => {
      id = addPin(doc, "가", 0);
    });
    const field = startField();
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "10:00" } });
    act(() => void setPinArriveAt(doc, id, 660, REMOTE));
    expect(startField()).toBe(field);
    expect(field.value).toBe("10:00");
    act(() => field.blur());
    expect(readDayStarts(doc, 3).get(1)).toBe(600);

    // 쓴 것을 지우고 나가면 쓸모없는 칸은 사라진다.
    act(() => field.focus());
    fireEvent.change(field, { target: { value: "" } });
    act(() => field.blur());
    expect(screen.queryByLabelText("시작 시각")).toBeNull();
  });

  it("시작만 알면 머무는 시간을 적으라고 알린다", async () => {
    await open((doc) => {
      setPinArriveAt(doc, addPin(doc, "가", 0), 510, REMOTE);
      addPin(doc, "나", 1);
    });
    expect(
      screen.getByText("머무는 시간을 적으면 다음 시각을 세어 줘요."),
    ).toBeTruthy();
    expect(screen.queryByText(/08:30 시작|빼고 셌어요/)).toBeNull();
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
    expect(screen.queryByRole("group", { name: "머무는 시간" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /^머무는 시간/ }));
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
    expect(rowOf("가")).toContain("10:00 도착1시간 · 11:00 출발");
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
    // 숙소에서 가는 시간을 몰라 새로 아는 것이 없다. 나선 시각을 되풀이하지 않는다.
    expect(card.textContent).not.toContain("빨라도");
    const list = screen.getByRole("list", { name: "오늘 동선" });
    expect(list.textContent).toContain("10:00 출발");
    expect(list.textContent).toContain("빨라도 11:00 도착");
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

describe("방문 시각", () => {
  const visitField = () => screen.getByLabelText<HTMLInputElement>("방문 시각");
  const openVisit = () =>
    userEvent.click(screen.getByRole("button", { name: /^방문 시각/ }));
  const visitOf = (doc: Y.Doc, id: string) => readPin(doc, id)?.arriveAt;

  it("핀 카드에서 적고 지운다. 시작 시각 없이도 동선에 나오고, 되돌리기 한 번에 사라진다", async () => {
    let id = "";
    const { doc } = await open((doc) => {
      id = addPin(doc, "가", 0);
    });
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    // 지금 값만 보이고, 누르면 고치는 칸이 열린다.
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
    await openVisit();
    fireEvent.change(visitField(), { target: { value: "18:00" } });
    expect(visitOf(doc, id)).toBeUndefined();
    fireEvent.keyDown(visitField(), { key: "Enter" });
    expect(visitOf(doc, id)).toBe(1080);
    expect(rowOf("가")).toContain("방문 시각 18:00");
    expect(readDayStarts(doc, 3).size).toBe(0);

    await userEvent.click(
      screen.getByRole("button", { name: "방문 시각 지우기" }),
    );
    expect(visitOf(doc, id)).toBeUndefined();
    // 단추가 사라져도 초점을 잃지 않는다.
    expect(document.activeElement).toBe(visitField());
    undo();
    expect(visitOf(doc, id)).toBe(1080);
    undo();
    expect(visitOf(doc, id)).toBeUndefined();
    expect(rowOf("가")).toBe("미정1가");
  });

  it("동선의 시계 단추는 카드를 열고 칸에 초점을 준다. 그냥 다시 열면 주지 않는다", async () => {
    // jsdom에는 없다.
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await open((doc) => {
      addPin(doc, "가", 0);
      addPin(doc, "나", 1);
    });
    const clock = (name: string) =>
      within(route()).getByRole("button", {
        name: new RegExp(`^${name} .+, 시간 적기$`),
      });
    await userEvent.click(clock("가"));
    expect(document.activeElement).toBe(visitField());
    expect(scroll).toHaveBeenCalled();
    // 카드가 열려 있어도 다시 데려간다.
    await userEvent.click(clock("가"));
    expect(document.activeElement).toBe(visitField());
    // 칸을 접은 뒤에 눌러도 다시 열고 데려간다.
    await openVisit();
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
    await userEvent.click(clock("가"));
    expect(document.activeElement).toBe(visitField());
    await userEvent.click(
      within(route()).getByRole("button", { name: /^2\s*나/ }),
    );
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
  });

  it("남이 적으면 바로 다시 센다. 늦거나 순서가 어긋나면 그 줄에 알린다", async () => {
    let ids: string[] = [];
    const { doc, travelCalls } = await open((doc) => {
      ids = [addPin(doc, "가", 0), addPin(doc, "나", 1)];
      setPinStay(doc, ids[0]!, 120, REMOTE);
      setDayStart(doc, 1, 600, REMOTE);
    });
    act(() => void setPinArriveAt(doc, ids[1]!, 690, REMOTE));
    expect(rowOf("나")).toContain("앞 일정 때문에 적어도 30분 늦어요.");
    act(() => void setPinArriveAt(doc, ids[0]!, 780, REMOTE));
    expect(rowOf("나")).toContain("순서를 확인해 주세요.");
    expect(screen.getByText("첫 장소의 방문 시각 13:00부터 세요")).toBeTruthy();
    act(() => void setPinArriveAt(doc, ids[1]!, 1080, REMOTE));
    expect(rowOf("나")).not.toMatch(/늦어요|순서를/);
    expect(travelCalls()).toBe(0);
  });

  it("후보와 숙소에는 칸이 없고, 확정을 되돌려도 값은 남는다", async () => {
    let id = "";
    const { doc } = await open((doc) => {
      id = addPin(doc, "가", 0);
      setPinArriveAt(doc, id, 1080, REMOTE);
    });
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    await openVisit();
    expect(visitField().value).toBe("18:00");
    act(() => {
      unconfirmPin(doc, id, REMOTE);
    });
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
    expect(visitOf(doc, id)).toBe(1080);
    act(() => {
      setPinCategory(doc, id, "lodging", REMOTE);
    });
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
  });

  it("보기 권한은 값만 보고 시계 단추가 없다", async () => {
    await open(
      (doc) => {
        setPinArriveAt(doc, addPin(doc, "가", 0), 1080, REMOTE);
      },
      { role: "VIEW" },
    );
    expect(rowOf("가")).toContain("방문 시각 18:00");
    expect(screen.queryByRole("button", { name: /시간 적기/ })).toBeNull();
    await userEvent.click(
      within(route()).getByRole("button", { name: /^1\s*가/ }),
    );
    expect(screen.queryByLabelText("방문 시각")).toBeNull();
    expect(screen.getByText("방문 시각").parentElement?.textContent).toBe(
      "방문 시각18:00",
    );
  });

  it("오늘 모드의 다음 장소와 목록에 나온다", async () => {
    await open(
      (doc) => {
        setPinArriveAt(doc, addPin(doc, "가", 1, 2), 1080, REMOTE);
      },
      { phone: true, now: Date.parse("2027-03-15T12:00:00+09:00") },
    );
    expect(
      screen.getByRole("group", { name: "다음 장소" }).textContent,
    ).toContain("방문 시각 18:00");
    expect(
      screen.getByRole("list", { name: "오늘 동선" }).textContent,
    ).toContain("방문 시각 18:00");
    expect(screen.queryByRole("button", { name: /시간 적기/ })).toBeNull();
  });

  it("보드는 카드의 이름 앞에 방문 시각을 적고, 첫 장소에 있으면 하루의 시작을 또 적지 않는다", async () => {
    await open((doc) => {
      setPinArriveAt(doc, addPin(doc, "가", 0), 660, REMOTE);
      addPin(doc, "나", 1);
    });
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    const column = screen.getByRole("region", { name: "Day 1" });
    expect(column.textContent).toContain("방문 시각 11:00 가기타");
    expect(column.textContent).not.toContain("시작");
  });
});
