// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import { createKakaoPin, createPin, readPins } from "../collab/pins";
import { confirmPin } from "../collab/route";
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

const OSAKA_SEARCH: Record<string, FakeReply> = {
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
