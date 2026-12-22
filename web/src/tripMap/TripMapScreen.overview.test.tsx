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
import type { Place, Trip } from "../api/endpoints";
import { createDroppedPin, setPinCategory, setPinMemo } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import { setPinArriveAt } from "../collab/schedule";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "busan",
};
const market: Place = {
  placeId: "k-market",
  name: "국제시장",
  category: "관광",
  address: "부산 중구 신창동",
  roadAddress: "부산 중구 국제시장2길",
  phone: "051-000-0000",
  lat: 35.1,
  lng: 129.03,
  placeUrl: "https://place.map.kakao.com/k-market",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const CTX = { participantId: "p-me", origin: "test" };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

/** 위도 0.01도는 약 1.1km다 */
function addStop(doc: Y.Doc, name: string, n: number, day: number): string {
  const ctx = { ...CTX, now: () => n };
  const position = { lat: 35 + n / 100, lng: 129 };
  const id = createDroppedPin(doc, { position, name }, ctx);
  confirmPin(doc, id, day, ctx);
  return id;
}

async function open(
  fill: (doc: Y.Doc) => void,
  {
    phone = false,
    readOnly = false,
    shown = trip,
    now = Date.parse("2027-01-01T12:00:00+09:00"),
  } = {},
) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const search = (query: string) =>
    `GET /api/places/search?${new URLSearchParams({ query, page: "1" })}`;
  const found = (places: Place[]) => ({
    status: 200,
    body: { places, isEnd: true },
  });
  const api = fakeFetch({
    [search("busan")]: found([]),
    [search("gukje")]: found([market]),
  });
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
        trip={shown}
        participants={[
          { id: "p-me", nickname: "나", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={readOnly}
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
  const names = (day: number) =>
    (readRoute(doc, 3).days.get(day) ?? []).map((id) =>
      (doc.getMap("pins").get(id) as Y.Map<unknown>).get("name"),
    );
  return { api, doc, names, map: loader.created()! };
}

const selectedTab = () =>
  screen.getByRole("tab", { selected: true }).textContent;
const section = (day: number) =>
  screen.getByRole("region", { name: `Day ${day}` });
const searchField = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: "장소 검색" });

describe("전체 일정 (결정 0070)", () => {
  it("넓은 화면은 모든 Day를 이어 보여 준다. 머리에 날짜와 곳 수, 거리를 적고 선은 흐리지 않다", async () => {
    const { map, api } = await open((doc) => {
      const first = addStop(doc, "부산역", 1, 1);
      setPinArriveAt(doc, first, 11 * 60, "test");
      setPinCategory(doc, first, "transport", "test");
      setPinMemo(doc, first, "짐 맡기기", "test");
      addStop(doc, "초량", 2, 1);
      addStop(doc, "해운대", 5, 2);
      addStop(doc, "동백섬", 6, 2);
    });
    expect(selectedTab()).toBe("전체");
    const head = (day: number) =>
      within(section(day)).getByRole("heading").textContent;
    expect(head(1)).toBe("Day 13월 14일(일)2곳 · 직선 1.1km");
    expect(head(2)).toBe("Day 23월 15일(월)2곳 · 직선 1.1km");
    expect(head(3)).toBe("Day 33월 16일(화)비어 있음");

    const rows = [...section(1).querySelectorAll(".route-row")].map(
      (row) => row.textContent,
    );
    expect(rows[0]).toBe("11:001부산역방문 시각 11:00교통 · 짐 맡기기");
    expect(rows[1]).toContain("초량");
    expect(rows[1]).toContain("앞 장소에서 직선 1.1km");

    expect(map.lines().map((line) => line.style.opacity)).toEqual([0.8, 0.8]);
    // 이동 시간은 부르지 않는다. 단추도 Day 탭에만 있다.
    expect(api.calls.some((c) => c.url.includes("travel-time"))).toBe(false);
    expect(screen.queryByRole("button", { name: "이동 시간 보기" })).toBeNull();
    expect(screen.queryByLabelText("시작 시각")).toBeNull();

    await userEvent.click(within(section(2)).getByTitle("Day 2만 자세히 보기"));
    expect(selectedTab()).toBe("Day 2");
    expect(screen.getByLabelText("시작 시각")).toBeTruthy();
  });

  it("다른 Day의 줄 사이와 빈 Day로 끌어 옮긴다", async () => {
    const { names } = await open((doc) => {
      addStop(doc, "부산역", 1, 1);
      addStop(doc, "초량", 2, 1);
      addStop(doc, "해운대", 5, 2);
    });
    const drag = (name: string, onto: Element, y: number) => {
      document.elementFromPoint = vi.fn(() => onto);
      const grip = screen.getByRole("button", { name: `${name} 순서 바꾸기` });
      const fire = (type: string, at: number) =>
        act(() => {
          grip.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              pointerType: "mouse",
              button: 0,
              buttons: type === "pointerup" ? 0 : 1,
              clientX: 10,
              clientY: at,
            }),
          );
        });
      fire("pointerdown", 500);
      fire("pointermove", y);
      const over = document.querySelector(".overview-day.drop-over");
      fire("pointerup", y);
      return over;
    };
    const row = section(2).querySelector("li.route-row")!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 100, 200, 40),
    );
    drag("부산역", row, 105);
    expect(names(1)).toEqual(["초량"]);
    expect(names(2)).toEqual(["부산역", "해운대"]);

    // 놓을 Day를 테두리로 알린다.
    expect(drag("초량", section(3).querySelector("h2")!, 300)).toBe(section(3));
    expect(names(1)).toEqual([]);
    expect(names(3)).toEqual(["초량"]);
  });

  it("장소 넣기를 누르면 검색칸으로 가고, 찾은 장소를 그 Day에 넣는다", async () => {
    const { doc } = await open((d) => {
      addStop(d, "부산역", 1, 1);
    });
    const name = "국제시장 Day 3에 바로 넣기";
    await userEvent.click(
      screen.getByRole("button", { name: "Day 3에 장소 넣기" }),
    );
    expect(document.activeElement).toBe(searchField());
    expect(searchField().placeholder).toBe("Day 3에 넣을 장소 이름");
    // 아무것도 적지 않고 떠나면 잊는다.
    await userEvent.tab();
    expect(searchField().placeholder).not.toContain("Day 3");

    await userEvent.type(searchField(), "gukje");
    await screen.findByRole("button", { name: "국제시장 추가" });
    expect(screen.queryByRole("button", { name })).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Day 3에 장소 넣기" }),
    );
    await userEvent.click(await screen.findByRole("button", { name }));
    expect(readRoute(doc, 3).days.get(3)).toHaveLength(1);
    expect(within(section(3)).getByText("국제시장")).toBeTruthy();
    expect(selectedTab()).toBe("전체");
  });

  it("보기 권한이면 손잡이와 넣기 단추가 없다", async () => {
    await open((doc) => void addStop(doc, "부산역", 1, 1), { readOnly: true });
    expect(within(section(1)).getByText("부산역")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /순서 바꾸기$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /넣기$/ })).toBeNull();
  });

  it("휴대폰은 Day 1, 여행하는 날은 오늘 Day, 하루짜리 여행은 그날을 먼저 보여 준다", async () => {
    const fill = (doc: Y.Doc) => void addStop(doc, "부산역", 1, 1);
    await open(fill, { phone: true });
    expect(selectedTab()).toBe("Day 1");
    fireEvent.click(screen.getByRole("tab", { name: "전체" }));
    expect(within(section(1)).getByText("부산역")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /순서 바꾸기$/ })).toBeNull();
    cleanup();

    await open(fill, { now: Date.parse("2027-03-15T12:00:00+09:00") });
    expect(selectedTab()).toBe("Day 2");
    cleanup();

    await open(fill, { shown: { ...trip, endDate: trip.startDate } });
    expect(selectedTab()).toBe("Day 1");
    expect(screen.queryByRole("tab", { name: "전체" })).toBeNull();
  });
});

describe("겹친 후보 묶기 (결정 0074)", () => {
  const cluster = () =>
    screen.queryByRole("button", { name: /^가까운 장소 \d+ 곳/ });

  it("전체 탭에서 가까운 후보를 묶고, 누르면 묶인 핀이 보이게 맞춘다. Day를 고르면 묶지 않는다", async () => {
    const { map } = await open((doc) => {
      const ctx = { ...CTX, now: () => 1 };
      createDroppedPin(
        doc,
        { position: { lat: 35, lng: 129 }, name: "가" },
        ctx,
      );
      createDroppedPin(
        doc,
        { position: { lat: 35.01, lng: 129 }, name: "나" },
        ctx,
      );
      addStop(doc, "부산역", 1, 1);
    });
    expect(selectedTab()).toBe("전체");
    expect(cluster()?.textContent).toBe("2");
    // 동선 번호는 묶지 않는다. 동선 핀의 이름은 보이는 번호로 시작한다(결정 0111).
    expect(document.querySelector('[aria-label="1 부산역"]')).not.toBeNull();
    expect(document.querySelector('[aria-label="가"]')).toBeNull();

    map.fitBounds.mockClear();
    await userEvent.click(cluster()!);
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
    const [fitted] = map.fitBounds.mock.calls[0]!;
    expect([...fitted].sort((a, b) => a.lat - b.lat)).toEqual([
      { lat: 35, lng: 129 },
      { lat: 35.01, lng: 129 },
    ]);

    await userEvent.click(screen.getByRole("tab", { name: /^Day 1/ }));
    expect(cluster()).toBeNull();
  });
});
