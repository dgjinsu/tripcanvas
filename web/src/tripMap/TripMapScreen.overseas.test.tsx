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
import { createKakaoPin, createPin, readPins } from "../collab/pins";
import { confirmPin } from "../collab/route";
import { setPinArriveAt } from "../collab/schedule";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 해외 여행의 지도 화면(결정 0087, 0088).
vi.mock("../pinPage/PinPage", () => ({
  PinPage: ({ label }: { label: string }) => <h2>{label} 페이지</h2>,
}));

const trip: Trip = {
  id: "t-1",
  title: "오사카 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "Osaka",
  country: "JP",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const ctx = { participantId: "p-me", origin: "test" };
const DOTONBORI = { lat: 34.6687, lng: 135.5013 };
const noon = (date: string) => Date.parse(`${date}T12:00:00+09:00`);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

/** 한국어 검색(결정 0096). 여행 지역(Osaka)의 가운데에서 가까운 곳을 먼저 찾는다 */
const KOREAN_DOTONBORI = `GET /api/places/world/korean-search?${new URLSearchParams(
  { query: "도톤보리", lat: "34.69", lng: "135.5" },
)}`;

/** OpenStreetMap에 적힌 node/42의 영업시간, 전화, 웹사이트(결정 0105). 일요일에 쉰다 */
const DETAILS_42 = `GET /api/places/world/details?${new URLSearchParams([
  ["osm", "node/42"],
])}`;

const OSAKA_SEARCH: Record<string, FakeReply> = {
  [DETAILS_42]: {
    status: 200,
    body: {
      places: [
        {
          osmId: "node/42",
          openingHours: "Mo-Sa 10:00-18:00; Su off",
          phone: "+81 6-1234-5678;+81 6-0000-0000",
          website: "https://dotonbori.example/",
        },
      ],
    },
  },
  [KOREAN_DOTONBORI]: {
    status: 200,
    body: {
      places: [
        {
          osmId: "node/4029007869",
          name: "도톤보리",
          category: null,
          address: "도톤보리, 오사카시, 오사카부, 일본",
          lat: 34.6687,
          lng: 135.5013,
          countryCode: "JP",
        },
      ],
    },
  },
  "GET /api/places/world/search?query=Osaka": {
    status: 200,
    body: {
      places: [
        {
          osmId: "relation/358674",
          name: "Osaka",
          category: "도시",
          address: "Osaka, Japan",
          lat: 34.69,
          lng: 135.5,
          countryCode: "JP",
        },
      ],
    },
  },
  "GET /api/places/world/search?query=Osaka&lat=34.69&lng=135.5": {
    status: 200,
    body: {
      places: [
        {
          osmId: "relation/358674",
          name: "Osaka",
          category: "도시",
          address: "Osaka, Japan",
          lat: 34.69,
          lng: 135.5,
          countryCode: "JP",
        },
      ],
    },
  },
  "GET /api/places/world/address?lat=34.6687&lng=135.5013": {
    status: 200,
    body: { address: "Dotonbori, Chuo Ward, Osaka, Japan" },
  },
};

async function setup({
  doc = new Y.Doc(),
  phone = false,
}: { doc?: Y.Doc; phone?: boolean } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: phone && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  const api = fakeFetch(OSAKA_SEARCH);
  vi.stubGlobal("fetch", api.fetch);
  const connection: TripConnection = {
    doc,
    awareness: null,
    getState: () => synced,
    reconnect: () => undefined,
    subscribe: () => () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
    <MemoryRouter>
      <TripMapScreen
        trip={trip}
        participants={[
          { id: "p-me", nickname: "진수", color: "#2563EB", owner: true },
        ]}
        meId="p-me"
        token="token-a"
        readOnly={false}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        now={() => noon("2027-03-15")}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => Promise.resolve());
  return { doc, api, view: loader.created()! };
}

describe("해외 여행의 지도 화면", () => {
  it("한국어 검색어는 치는 동안 찾지 않고, 검색을 누르면 찾아 한국어 이름으로 핀을 넣는다(결정 0096)", async () => {
    const { doc, api } = await setup();
    const input = screen.getByRole("searchbox", { name: "장소 검색" });
    expect(input.getAttribute("placeholder")).toBe(
      "장소 이름으로 찾기 (예: 에펠탑, Dotonbori)",
    );
    const korean = () =>
      api.calls.filter((call) => call.url.includes("/korean-search"));

    await userEvent.type(input, "도톤보리");
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(screen.getByText("한국어는 검색을 누르면 찾아요.")).toBeTruthy();
    expect(korean()).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "검색" }));
    const results = await screen.findByRole("list", { name: "검색 결과" });
    expect(within(results).getByText("도톤보리")).toBeTruthy();
    // 이미 찾은 글에서 Enter를 눌러도 다시 부르지 않는다.
    fireEvent.keyDown(input, { key: "Enter" });
    expect(korean()).toHaveLength(1);
    expect(
      screen.getByText(
        "장소 검색: Photon · Nominatim · © OpenStreetMap 기여자",
      ),
    ).toBeTruthy();

    await userEvent.click(
      within(results).getByRole("button", { name: "도톤보리 추가" }),
    );
    expect(readPins(doc)).toMatchObject([
      { name: "도톤보리", osm: "node/4029007869", position: DOTONBORI },
    ]);
  });

  it("영어 검색어는 지금처럼 치는 대로 찾는다", async () => {
    const { api } = await setup();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "Osaka",
    );
    const results = await screen.findByRole("list", { name: "검색 결과" });
    expect(within(results).getByText("Osaka")).toBeTruthy();
    expect(screen.queryByText("한국어는 검색을 누르면 찾아요.")).toBeNull();
    expect(
      api.calls.filter((call) => call.url.includes("/korean-search")),
    ).toEqual([]);
  });

  it("핀 카드에 카카오맵 대신 구글 지도와 OpenStreetMap 링크를 둔다", async () => {
    const doc = new Y.Doc();
    const id = createPin(
      doc,
      { position: DOTONBORI, osm: "node/42", name: "Dotonbori" },
      ctx,
    );
    await setup({ doc });
    act(() =>
      document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)?.click(),
    );

    expect(
      await screen.findByText("Dotonbori, Chuo Ward, Osaka, Japan"),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "구글 지도에서 보기" })
        .getAttribute("href"),
    ).toBe("https://www.google.com/maps/search/?api=1&query=34.6687,135.5013");
    expect(
      screen
        .getByRole("link", { name: "OpenStreetMap에서 보기" })
        .getAttribute("href"),
    ).toBe("https://www.openstreetmap.org/node/42");
  });

  it("핀 카드에 OpenStreetMap에 적힌 영업시간, 전화, 웹사이트를 출처와 함께 보여 준다(결정 0105)", async () => {
    const doc = new Y.Doc();
    const id = createPin(
      doc,
      { position: DOTONBORI, osm: "node/42", name: "Dotonbori" },
      ctx,
    );
    const { api } = await setup({ doc });
    act(() =>
      document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)?.click(),
    );

    expect(await screen.findByText("날마다 달라요")).toBeTruthy();
    expect(screen.getByText("Day 1 · 3월 14일(일)")).toBeTruthy();
    expect(screen.getByText("Mo-Sa 10:00-18:00; Su off")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "+81 6-1234-5678" })
        .getAttribute("href"),
    ).toBe("tel:+81612345678");
    expect(screen.getByRole("link", { name: "+81 6-0000-0000" })).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "dotonbori.example" })
        .getAttribute("href"),
    ).toBe("https://dotonbori.example/");
    expect(
      screen.getByRole("link", { name: "© OpenStreetMap 기여자" }),
    ).toBeTruthy();
    expect(
      api.calls.filter((call) =>
        call.url.startsWith("/api/places/world/details"),
      ),
    ).toHaveLength(1);
  });

  it("방문 시각이 영업시간 밖이면 동선 줄에 알린다(결정 0105)", async () => {
    const doc = new Y.Doc();
    const id = createPin(
      doc,
      { position: DOTONBORI, osm: "node/42", name: "Dotonbori" },
      ctx,
    );
    confirmPin(doc, id, 2, ctx);
    setPinArriveAt(doc, id, 9 * 60, ctx.origin);
    await setup({ doc });

    // 오늘(3월 15일 월요일)은 Day 2다. 10시에 연다.
    expect(
      await screen.findByText("도착할 때 아직 열지 않아요. 10:00에 열어요."),
    ).toBeTruthy();
    act(() => {
      setPinArriveAt(doc, id, 11 * 60, ctx.origin);
    });
    await waitFor(() =>
      expect(screen.queryByText(/아직 열지 않아요/)).toBeNull(),
    );
  });

  it("영업시간을 받지 못하면 핀 카드에서 다시 불러온다", async () => {
    const doc = new Y.Doc();
    const id = createPin(
      doc,
      { position: DOTONBORI, osm: "node/7", name: "Namba" },
      ctx,
    );
    const { api } = await setup({ doc });
    act(() =>
      document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)?.click(),
    );
    const retry = await screen.findByRole("button", { name: "다시 불러오기" });
    await userEvent.click(retry);
    await screen.findByRole("button", { name: "다시 불러오기" });
    expect(
      api.calls.filter((call) =>
        call.url.startsWith("/api/places/world/details"),
      ),
    ).toHaveLength(2);
  });

  it("카카오 핀은 카카오로 다시 찾지 않는다. 카카오 값은 해외 지도에 그리지 않는다", async () => {
    const doc = new Y.Doc();
    createKakaoPin(doc, { placeId: "26338954", query: "부산 카페" }, ctx);
    const { api } = await setup({ doc });
    await act(() => Promise.resolve());
    expect(readPins(doc)).toHaveLength(1);
    expect(
      api.calls.filter((call) => call.url.startsWith("/api/places/search")),
    ).toEqual([]);
  });

  it("오늘 모드는 구글 지도로 길을 찾고 네이버 지도 링크를 두지 않는다", async () => {
    const doc = new Y.Doc();
    const id = createPin(
      doc,
      { position: DOTONBORI, osm: "node/42", name: "Dotonbori" },
      ctx,
    );
    confirmPin(doc, id, 2, ctx);
    await setup({ doc, phone: true });
    const card = within(
      within(screen.getByRole("region", { name: "오늘 일정" })).getByRole(
        "group",
        { name: "다음 장소" },
      ),
    );
    expect(
      card
        .getByRole("link", { name: "Dotonbori 구글 지도로 길찾기" })
        .getAttribute("href"),
    ).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=34.6687,135.5013",
    );
    expect(card.queryByRole("link", { name: /네이버/ })).toBeNull();
    expect(card.queryByRole("link", { name: /카카오맵/ })).toBeNull();
  });
});
