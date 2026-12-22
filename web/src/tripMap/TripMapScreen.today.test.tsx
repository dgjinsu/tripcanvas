// @vitest-environment jsdom
import {
  act,
  cleanup,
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
import { readLegTimes, setLegTime } from "../collab/legTimes";
import { confirmLodging } from "../collab/lodging";
import {
  createDroppedPin,
  createKakaoPin,
  renamePin,
  setPinCategory,
} from "../collab/pins";
import { confirmPin, unconfirmPin } from "../collab/route";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY, sheetFitPadding } from "./mobileSheet";
import { visitedKey } from "./todayVisited";
import { TripMapScreen } from "./TripMapScreen";

// 오늘 모드(결정 0049). 핀 페이지는 무거워서 열렸는지만 본다.
vi.mock("../pinPage/PinPage", () => ({
  PinPage: ({ label }: { label: string }) => <h2>{label} 페이지</h2>,
}));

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
const ctx = { participantId: "p-me", origin: "test" };
const noon = (date: string) => Date.parse(`${date}T12:00:00+09:00`);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** 이름 붙인 직접 핀. 위도 0.01도마다 약 1.1km다 */
function addPin(doc: Y.Doc, name: string, lat: number, day?: number) {
  const id = createDroppedPin(doc, { position: { lat, lng: 129 } }, ctx);
  renamePin(doc, id, name, "test");
  if (day !== undefined) {
    confirmPin(doc, id, day, ctx);
  }
  return id;
}

function addLodging(doc: Y.Doc, nights: number[]) {
  const id = addPin(doc, "바다 숙소", 35.0);
  setPinCategory(doc, id, "lodging", "test");
  confirmLodging(doc, id, nights, ctx);
  return id;
}

async function setup({
  doc = new Y.Doc(),
  now = noon("2027-03-15"),
  phone = true,
  role = "EDIT",
  dates = {},
  state = synced,
  routes = {},
}: {
  doc?: Y.Doc;
  now?: number;
  phone?: boolean;
  role?: "EDIT" | "VIEW";
  dates?: Partial<Trip>;
  state?: ConnectionState;
  routes?: Record<string, FakeReply>;
} = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const api = fakeFetch(routes);
  vi.stubGlobal("fetch", api.fetch);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => state,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const clock = { now };
  const readClock = () => clock.now;
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={{ ...trip, ...dates }}
        participants={[
          { id: "p-me", nickname: "진수", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={state}
        owner={null}
        loadMap={loader}
        now={readClock}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  return { doc, clock, api, view: loader.created()! };
}

const panel = () => screen.getByRole("region", { name: "오늘 일정" });
const noPanel = () => screen.queryByRole("region", { name: "오늘 일정" });
const nextCard = () =>
  within(panel()).getByRole("group", { name: "다음 장소" });
const route = () => within(panel()).getByRole("list", { name: "오늘 동선" });
const selectedTab = () => screen.getByRole("tab", { selected: true });

describe("오늘 모드: 언제 보이나", () => {
  it.each([
    ["2027-03-14", "Day 1 · 3월 14일(일)"],
    ["2027-03-15", "Day 2 · 3월 15일(월)"],
    ["2027-03-16", "Day 3 · 3월 16일(화)"],
  ])("%s에 열면 시트를 펼치고 %s를 보여 준다", async (date, title) => {
    await setup({ now: noon(date) });
    expect(within(panel()).getByRole("heading", { name: title })).toBeTruthy();
    expect(
      screen.getByRole("complementary", { name: "일정 시트" }).dataset.sheet,
    ).toBe("expanded");
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("처음 지도를 맞출 때 펼친 시트가 덮는 만큼 아래를 비운다", async () => {
    const doc = new Y.Doc();
    addPin(doc, "동백섬", 35.01, 2);
    addPin(doc, "광안리", 35.03, 2);
    const { view } = await setup({ doc });
    expect(view.fitBounds).toHaveBeenCalledExactlyOnceWith(
      [expect.anything(), expect.anything()],
      sheetFitPadding("expanded", window.innerHeight),
    );
  });

  it("하루 여행도 그날에는 오늘 모드다", async () => {
    await setup({ dates: { startDate: "2027-03-15", endDate: "2027-03-15" } });
    expect(within(panel()).getByText(/^Day 1/)).toBeTruthy();
  });

  it.each(["2027-03-13", "2027-03-17"])(
    "기간 밖(%s)이면 바꾸는 단추도 없고 Day 1을 고른다",
    async (date) => {
      await setup({ now: noon(date) });
      expect(noPanel()).toBeNull();
      expect(screen.queryByRole("group", { name: "보는 일정" })).toBeNull();
      expect(selectedTab().textContent).toBe("Day 1");
    },
  );

  it("데스크톱은 오늘 Day 탭만 먼저 고른다", async () => {
    await setup({ phone: false });
    expect(noPanel()).toBeNull();
    expect(screen.queryByRole("group", { name: "보는 일정" })).toBeNull();
    expect(selectedTab().textContent).toBe("Day 2");
  });

  it("전체 일정으로 바꾸면 오늘 Day 탭부터 보이고, 오늘로 돌아온다", async () => {
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "전체 일정" }));
    expect(noPanel()).toBeNull();
    expect(selectedTab().textContent).toBe("Day 2");
    await userEvent.click(screen.getByRole("tab", { name: "Day 3" }));
    await userEvent.click(screen.getByRole("button", { name: "오늘" }));
    expect(within(panel()).getByText(/^Day 2/)).toBeTruthy();
  });

  it("화면으로 돌아왔을 때 날짜가 바뀌었으면 새 Day로 넘어간다", async () => {
    const { clock } = await setup();
    clock.now = noon("2027-03-16");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(within(panel()).getByText(/^Day 3/)).toBeTruthy();

    clock.now = noon("2027-03-17");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(noPanel()).toBeNull();
  });

  it("데스크톱에서 사람이 고른 탭은 날짜가 바뀌어도 그대로다", async () => {
    const { clock } = await setup({ phone: false });
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    clock.now = noon("2027-03-16");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(selectedTab().textContent).toBe("Day 1");
  });
});

describe("오늘 모드: 해외 여행(결정 0095)", () => {
  it("뉴욕 여행은 뉴욕의 날짜로 오늘 Day를 고른다", async () => {
    // 한국 3월 15일 오전 10시는 뉴욕 3월 14일 밤 9시다. 국내 여행이면 Day 2다.
    await setup({
      now: Date.parse("2027-03-15T10:00:00+09:00"),
      dates: { country: "US", region: "New York" },
    });
    expect(
      within(panel()).getByRole("heading", { name: "Day 1 · 3월 14일(일)" }),
    ).toBeTruthy();
  });

  it("여행 설정에서 고른 시간대를 지역보다 먼저 쓴다", async () => {
    // 같은 때 하와이는 3월 14일 오후 3시, 지역 글의 뉴욕은 3월 14일 밤 9시, 한국은 3월 15일이다.
    await setup({
      now: Date.parse("2027-03-15T10:00:00+09:00"),
      dates: {
        country: "US",
        region: "New York",
        timeZone: "Pacific/Honolulu",
        startDate: "2027-03-15",
        endDate: "2027-03-16",
      },
    });
    expect(noPanel()).toBeNull();
    expect(selectedTab().textContent).toBe("Day 1");
  });

  it("여행지의 자정이 지나면 다음 Day로 넘어간다", async () => {
    const { clock } = await setup({
      now: Date.parse("2027-03-14T23:00:00+01:00"),
      dates: { country: "FR", region: "Paris" },
    });
    expect(within(panel()).getByText(/^Day 1/)).toBeTruthy();
    clock.now = Date.parse("2027-03-15T00:00:00+01:00");
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(within(panel()).getByText(/^Day 2/)).toBeTruthy();
  });

  it("기기와 여행지의 시계가 다르면 현지 시각을 적는다", async () => {
    // 네팔은 UTC+5:45라 이 시험을 돌리는 기기와 시계가 다르다.
    await setup({
      now: Date.parse("2027-03-15T09:30:00+05:45"),
      dates: { country: "NP", region: "Kathmandu" },
    });
    expect(within(panel()).getByText("현지 09:30")).toBeTruthy();
  });
});

describe("오늘 모드: 다음 장소와 다녀왔어요", () => {
  it("동선 순서대로 다음 장소를 보여 주고, 표시는 이 기기에 핀 id로만 남는다", async () => {
    const doc = new Y.Doc();
    const first = addPin(doc, "동백섬", 35.01, 2);
    addPin(doc, "광안리", 35.03, 2);
    addPin(doc, "내일 갈 곳", 35.04, 3);
    await setup({ doc });
    const updates = vi.fn();
    doc.on("update", updates);

    expect(within(nextCard()).getByText("동백섬")).toBeTruthy();
    expect(within(nextCard()).getByText("다음 장소")).toBeTruthy();
    expect(within(panel()).getByText("2곳 남음 · 직선 2.2km")).toBeTruthy();
    expect(within(panel()).queryByText("내일 갈 곳")).toBeNull();

    await userEvent.click(
      within(nextCard()).getByRole("button", { name: "다녀왔어요" }),
    );
    expect(within(nextCard()).getByText("광안리")).toBeTruthy();
    expect(within(nextCard()).getByText("다음 장소 · 직선 2.2km")).toBeTruthy();
    expect(localStorage.getItem(visitedKey("t-1"))).toBe(
      JSON.stringify([first]),
    );

    const check = within(route()).getByRole("button", {
      name: "동백섬 다녀왔어요",
    });
    expect(check.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(check);
    expect(within(nextCard()).getByText("동백섬")).toBeTruthy();
    expect(updates).not.toHaveBeenCalled();
  });

  it("모두 다녀왔으면 알리고, 그날 밤 숙소로 가는 길을 보여 준다", async () => {
    const doc = new Y.Doc();
    addLodging(doc, [1, 2]);
    addPin(doc, "동백섬", 35.01, 2);
    await setup({ doc });

    // 숙소는 시작과 끝에 나오고 다녀왔어요 단추가 없다.
    expect(within(route()).getAllByText("바다 숙소")).toHaveLength(2);
    expect(
      within(route()).queryByRole("button", { name: "바다 숙소 다녀왔어요" }),
    ).toBeNull();
    expect(within(nextCard()).getByText("다음 장소 · 직선 1.1km")).toBeTruthy();

    await userEvent.click(
      within(nextCard()).getByRole("button", { name: "다녀왔어요" }),
    );
    const done = within(panel()).getByRole("group", { name: "오늘 일정 끝" });
    expect(within(done).getByText("오늘 장소를 모두 다녀왔어요.")).toBeTruthy();
    expect(
      within(done)
        .getByRole("link", { name: "바다 숙소 카카오맵으로 길찾기" })
        .getAttribute("href"),
    ).toContain("https://map.kakao.com/link/to/");
  });

  it("빈 날은 장소가 없다고 하고, 문서를 받기 전에는 불러오는 중이라고 한다", async () => {
    await setup();
    expect(within(panel()).getByText(/넣은 장소가 없어요/)).toBeTruthy();
    expect(
      within(panel()).queryByRole("list", { name: "오늘 동선" }),
    ).toBeNull();
    cleanup();

    await setup({
      state: { status: "connecting", readOnly: false, localLoaded: false },
    });
    expect(within(panel()).getByText("일정을 불러오는 중이에요.")).toBeTruthy();
  });

  it("장소 없이 같은 숙소에 묵는 날은 숙소를 한 번만 그린다", async () => {
    const doc = new Y.Doc();
    addLodging(doc, [1, 2]);
    await setup({ doc });
    expect(within(route()).getAllByText("바다 숙소")).toHaveLength(1);
  });

  it("남이 확정을 되돌리면 빠지고, 다시 확정하면 다녀온 표시가 남아 있다", async () => {
    const doc = new Y.Doc();
    const first = addPin(doc, "동백섬", 35.01, 2);
    addPin(doc, "광안리", 35.03, 2);
    localStorage.setItem(visitedKey("t-1"), JSON.stringify([first]));
    await setup({ doc });
    expect(within(nextCard()).getByText("광안리")).toBeTruthy();

    act(() => {
      unconfirmPin(doc, first, "remote");
    });
    expect(within(panel()).queryByText("동백섬")).toBeNull();
    expect(within(nextCard()).getByText("광안리")).toBeTruthy();

    act(() => {
      confirmPin(doc, first, 2, ctx);
    });
    expect(
      within(route())
        .getByRole("button", { name: "동백섬 다녀왔어요" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("위치를 못 찾은 카카오 핀도 다음 장소가 되고 장소 id로 길을 찾는다", async () => {
    const doc = new Y.Doc();
    const id = createKakaoPin(
      doc,
      { placeId: "26338954", query: "부산 바다 카페" },
      ctx,
    );
    confirmPin(doc, id, 2, ctx);
    await setup({ doc });

    const card = nextCard();
    expect(
      await within(card).findByRole("button", { name: /다시 찾기$/ }),
    ).toBeTruthy();
    const href = (name: RegExp) =>
      within(card).getByRole("link", { name }).getAttribute("href");
    expect(href(/카카오맵/)).toBe("https://map.kakao.com/link/to/26338954");
    expect(href(/네이버/)).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent("부산 바다 카페")}`,
    );
  });
});

describe("오늘 모드: 핀 페이지", () => {
  it("편집 권한이면 사진 올리기와 메모가 그 장소의 페이지를 연다", async () => {
    const doc = new Y.Doc();
    addPin(doc, "동백섬", 35.01, 2);
    await setup({ doc });
    const card = within(nextCard());
    expect(card.getByRole("button", { name: "메모" })).toBeTruthy();
    await userEvent.click(card.getByRole("button", { name: "사진 올리기" }));
    expect(
      await screen.findByRole("heading", { name: "동백섬 페이지" }),
    ).toBeTruthy();
  });

  it("보기 권한이면 페이지 보기만 있고, 다녀왔어요는 된다", async () => {
    const doc = new Y.Doc();
    addPin(doc, "동백섬", 35.01, 2);
    await setup({ doc, role: "VIEW" });
    expect(
      within(nextCard())
        .getAllByRole("button")
        .map((b) => b.textContent)
        .slice(1),
    ).toEqual(["다녀왔어요", "페이지 보기"]);
  });
});

describe("오늘 모드: 다음 장소까지 이동 시간", () => {
  const url = (from: number, to: number) =>
    `GET /api/places/travel-time?${new URLSearchParams({
      mode: "transit",
      fromLat: String(from),
      fromLng: "129",
      toLat: String(to),
      toLng: "129",
    })}`;
  const minutes = (n: number) => ({
    status: 200,
    body: { status: "OK", seconds: n * 60, meters: 100, transfers: 0 },
  });

  it("누르면 다음 장소까지 한 구간만 부르고, 다녀오면 다음 구간으로 넘어간다", async () => {
    const doc = new Y.Doc();
    addLodging(doc, [1, 2]);
    addPin(doc, "동백섬", 35.01, 2);
    addPin(doc, "광안리", 35.03, 2);
    const { api } = await setup({
      doc,
      routes: {
        [url(35, 35.01)]: minutes(16),
        [url(35.01, 35.03)]: minutes(70),
        [url(35.03, 35)]: minutes(25),
      },
    });
    const asked = () =>
      api.calls.filter((call) => call.url.includes("travel-time")).length;
    expect(asked()).toBe(0);
    const show = () =>
      within(panel()).getByRole("button", { name: "이동 시간 보기" });

    await userEvent.click(show());
    expect(await within(nextCard()).findByText("대중교통 16분")).toBeTruthy();
    expect(within(nextCard()).getByText("이동 시간: 카카오맵")).toBeTruthy();
    expect(asked()).toBe(1);

    await userEvent.click(
      within(nextCard()).getByRole("button", { name: "다녀왔어요" }),
    );
    expect(within(nextCard()).queryByText(/대중교통 \d/)).toBeNull();
    expect(asked()).toBe(1);
    await userEvent.click(show());
    expect(
      await within(nextCard()).findByText("대중교통 1시간 10분"),
    ).toBeTruthy();

    // 모두 다녀오면 숙소로 돌아가는 구간을 볼 수 있다.
    await userEvent.click(
      within(nextCard()).getByRole("button", { name: "다녀왔어요" }),
    );
    await userEvent.click(show());
    expect(await within(panel()).findByText("대중교통 25분")).toBeTruthy();
    expect(asked()).toBe(3);

    // 전체 일정은 같은 값을 다시 부르지 않고 쓴다.
    await userEvent.click(screen.getByRole("button", { name: "전체 일정" }));
    expect(screen.getByText(/이동 약 1시간 51분/)).toBeTruthy();
    expect(asked()).toBe(3);
  });

  it("다음 장소까지 시간을 적고 고치고 지운다. 적은 구간은 카카오에 묻지 않는다(결정 0104)", async () => {
    const doc = new Y.Doc();
    const stay = addLodging(doc, [1, 2]);
    const first = addPin(doc, "동백섬", 35.01, 2);
    const second = addPin(doc, "광안리", 35.03, 2);
    const { api } = await setup({ doc });
    const asked = () =>
      api.calls.filter((call) => call.url.includes("travel-time")).length;

    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 적기",
      }),
    );
    // 카카오의 이동 방법 단추와 겹치지 않게 고치는 칸 안에서 고른다.
    const editor = within(nextCard()).getByRole("group", {
      name: "동백섬까지 이동 시간",
    });
    await userEvent.click(within(editor).getByRole("button", { name: "걷기" }));
    await userEvent.type(
      within(editor).getByRole("textbox", { name: "걸리는 시간" }),
      "12{Enter}",
    );
    expect(readLegTimes(doc).get(`${stay}>${first}`)).toEqual({
      minutes: 12,
      mode: "walk",
    });
    expect(within(nextCard()).getByText("걷기 12분")).toBeTruthy();
    // 적은 구간이라 카카오 단추가 없다.
    expect(
      within(panel()).queryByRole("button", { name: "이동 시간 보기" }),
    ).toBeNull();

    // 남이 적은 다음 구간은 동선에도 보인다.
    act(() => {
      setLegTime(doc, first, second, { minutes: 30, mode: "taxi" }, "r");
    });
    expect(within(route()).getByText("직선 2.2km · 택시 30분")).toBeTruthy();

    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 고치기",
      }),
    );
    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 지우기",
      }),
    );
    expect(readLegTimes(doc).has(`${stay}>${first}`)).toBe(false);
    expect(
      within(panel()).getByRole("button", { name: "이동 시간 보기" }),
    ).toBeTruthy();
    expect(asked()).toBe(0);
  });

  it("쓰는 동안 남이 같은 구간을 적거나 지워도 칸과 초안이 남고, 바꾸지 않고 저장하면 남의 값을 덮지 않는다(결정 0104)", async () => {
    const doc = new Y.Doc();
    const stay = addLodging(doc, [1, 2]);
    const first = addPin(doc, "동백섬", 35.01, 2);
    await setup({ doc });
    const write = (value: { minutes: number; mode: "taxi" | "car" } | null) =>
      act(() => {
        setLegTime(doc, stay, first, value, "r");
      });
    const editor = () =>
      within(nextCard()).getByRole("group", { name: "동백섬까지 이동 시간" });
    const field = () =>
      within(editor()).getByRole<HTMLInputElement>("textbox", {
        name: "걸리는 시간",
      });

    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 적기",
      }),
    );
    await userEvent.type(field(), "25");
    // 남이 적으면 카카오 줄이 빠지고, 지우면 다시 생긴다. 쓰던 칸은 그대로다.
    write({ minutes: 20, mode: "taxi" });
    expect(
      within(panel()).queryByRole("button", { name: "이동 시간 보기" }),
    ).toBeNull();
    expect(field().value).toBe("25");
    expect(document.activeElement).toBe(field());
    write(null);
    expect(
      within(panel()).getByRole("button", { name: "이동 시간 보기" }),
    ).toBeTruthy();
    expect(field().value).toBe("25");
    expect(document.activeElement).toBe(field());
    await userEvent.keyboard("{Escape}");
    expect(readLegTimes(doc).has(`${stay}>${first}`)).toBe(false);

    // 빈 칸을 연 사이 남이 적었다. 그대로 저장해도 지우지 않는다.
    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 적기",
      }),
    );
    write({ minutes: 20, mode: "taxi" });
    await userEvent.type(field(), "{Enter}");
    expect(readLegTimes(doc).get(`${stay}>${first}`)).toEqual({
      minutes: 20,
      mode: "taxi",
    });

    // 연 사이 남이 고쳤다. 바꾸지 않고 저장하면 연 때의 값으로 덮지 않는다.
    await userEvent.click(
      within(nextCard()).getByRole("button", {
        name: "동백섬까지 이동 시간 고치기",
      }),
    );
    expect(field().value).toBe("20분");
    write({ minutes: 30, mode: "car" });
    await userEvent.type(field(), "{Enter}");
    expect(readLegTimes(doc).get(`${stay}>${first}`)).toEqual({
      minutes: 30,
      mode: "car",
    });
    expect(within(nextCard()).getByText("차 30분")).toBeTruthy();
  });

  it("보기 권한은 적은 시간을 보기만 한다", async () => {
    const doc = new Y.Doc();
    const stay = addLodging(doc, [1, 2]);
    const first = addPin(doc, "동백섬", 35.01, 2);
    setLegTime(doc, stay, first, { minutes: 12, mode: null }, "r");
    await setup({ doc, role: "VIEW" });
    expect(within(nextCard()).getByText("이동 12분")).toBeTruthy();
    expect(
      within(nextCard()).queryByRole("button", { name: /이동 시간 고치기/ }),
    ).toBeNull();
  });

  it("앞자리가 없는 첫 장소에는 단추가 없다", async () => {
    const doc = new Y.Doc();
    addPin(doc, "동백섬", 35.01, 2);
    await setup({ doc });
    expect(
      within(panel()).queryByRole("button", { name: "이동 시간 보기" }),
    ).toBeNull();
  });
});
