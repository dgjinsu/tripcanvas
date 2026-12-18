// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { Place, Trip } from "../api/endpoints";
import { createDroppedPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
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

const pinOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)!;
const rowOf = (id: string) =>
  document.querySelector<HTMLElement>(`[data-link-pin="${id}"]`)!;
const mouse = (target: Element, type: "enter" | "leave") =>
  type === "enter"
    ? fireEvent.pointerEnter(target, { pointerType: "mouse" })
    : fireEvent.pointerLeave(target, { pointerType: "mouse" });

describe("목록과 지도 핀 잇기 (결정 0073)", () => {
  it("동선 줄에 마우스를 올리면 그 핀의 이름표를 띄우고, 내리면 거둔다", async () => {
    let station = "";
    await open((doc) => {
      station = addStop(doc, "부산역", 1, 1);
      addStop(doc, "초량", 2, 1);
    });
    const row = rowOf(station);
    expect(row.getAttribute("data-link-pin")).toBe(station);

    mouse(row, "enter");
    expect(pinOf(station).classList).toContain("map-pin--linked");
    expect(row.hasAttribute("data-linked")).toBe(true);

    mouse(row, "leave");
    expect(pinOf(station).classList).not.toContain("map-pin--linked");
    expect(row.hasAttribute("data-linked")).toBe(false);
  });

  it("손가락으로 줄을 눌러도 잇지 않는다. 누르면 카드가 열려 이름표가 뜬다", async () => {
    let station = "";
    await open((doc) => {
      station = addStop(doc, "부산역", 1, 1);
    });
    const row = rowOf(station);
    fireEvent.pointerEnter(row, { pointerType: "touch" });
    expect(pinOf(station).classList).not.toContain("map-pin--linked");
  });

  it("지도의 핀에 마우스를 올리면 목록에서 그 줄을 칠한다", async () => {
    let market = "";
    await open((doc) => {
      addStop(doc, "부산역", 1, 1);
      market = createDroppedPin(
        doc,
        { position: { lat: 35.2, lng: 129 }, name: "자갈치시장" },
        CTX,
      );
    });
    await userEvent.click(screen.getByRole("tab", { name: /후보/ }));
    mouse(pinOf(market), "enter");
    expect(rowOf(market).hasAttribute("data-linked")).toBe(true);
    expect(document.querySelectorAll("[data-linked]")).toHaveLength(1);
    mouse(pinOf(market), "leave");
    expect(rowOf(market).hasAttribute("data-linked")).toBe(false);
  });

  it("지도에서 누른 핀의 줄이 목록에서 가려 있으면 그 줄까지 민다", async () => {
    let far = "";
    await open((doc) => {
      addStop(doc, "부산역", 1, 1);
      far = addStop(doc, "해운대", 5, 3);
    });
    const card = document.querySelector<HTMLElement>(".trip-card")!;
    let scrolled: number | null = null;
    Object.defineProperty(card, "scrollTop", {
      configurable: true,
      get: () => 100,
      set: (value: number) => {
        scrolled = value;
      },
    });
    const rect = (top: number, bottom: number) =>
      ({
        top,
        bottom,
        left: 0,
        right: 300,
        width: 300,
        height: bottom - top,
      }) as DOMRect;
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        if (this === card) {
          return rect(0, 600);
        }
        if (this.classList.contains("tabs")) {
          return rect(40, 80);
        }
        if (this.getAttribute("data-link-pin") === far) {
          return rect(900, 960);
        }
        return rect(0, 0);
      },
    );
    act(() => pinOf(far).click());
    await waitFor(() => expect(scrolled).toBe(100 + 360 + 8));
    expect(
      rowOf(far).querySelector(".pin-row-main")?.getAttribute("aria-current"),
    ).toBe("true");
  });
});
