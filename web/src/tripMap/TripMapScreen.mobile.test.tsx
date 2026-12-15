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
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Participant, Place, Trip } from "../api/endpoints";
import { createDroppedPin, readPins, renamePin } from "../collab/pins";
import { confirmPin } from "../collab/route";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 휴대폰 화면(F-10). 배치는 CSS가 하고, 여기서는 휴대폰에서만 다른 동작을 본다.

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
const market: Place = {
  placeId: "k-market",
  name: "국제시장",
  category: "관광",
  address: "부산 중구 신창동",
  roadAddress: "부산 중구 국제시장2길",
  phone: null,
  lat: 35.1,
  lng: 129.03,
  placeUrl: "https://place.map.kakao.com/k-market",
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};
const searchUrl = (query: string) =>
  `GET /api/places/search?${new URLSearchParams({ query, page: "1" })}`;

const awarenessGroups: Awareness[][] = [];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const group of awarenessGroups.splice(0)) {
    destroyAwareness(...group);
  }
});

/** 이 크기 질의만 맞는 matchMedia. jsdom에는 matchMedia가 없다 */
function stubPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === MOBILE_QUERY,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function setup({
  role = "EDIT",
  routes = {},
  doc = new Y.Doc(),
}: {
  role?: "EDIT" | "VIEW";
  routes?: Record<string, FakeReply>;
  doc?: Y.Doc;
} = {}) {
  stubPhone();
  vi.stubGlobal(
    "fetch",
    fakeFetch({
      [searchUrl("busan")]: { status: 200, body: { places: [], isEnd: true } },
      ...routes,
    }).fetch,
  );
  const group = createAwarenessGroup(2);
  awarenessGroups.push(group);
  const [mine] = group as [Awareness, Awareness];
  const connection: TripConnection = {
    doc,
    awareness: mine,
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
        participants={participants}
        meId="p-minji"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        invites={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  const map = async () => {
    await waitFor(() => expect(loader.created()).not.toBeNull());
    await act(() => Promise.resolve());
    return loader.created()!;
  };
  return { doc, map };
}

const layer = () =>
  document.querySelector<HTMLElement>(".trip-screen")?.dataset.layer;
const sheet = () => screen.getByRole("complementary", { name: "일정 시트" });

describe("휴대폰 화면 (F-10)", () => {
  it("머리줄에 제목과 짧은 기간을 띄우고, 손잡이로 시트를 접고 편다", async () => {
    const { map } = setup();
    await map();

    expect(screen.getByText("3/14 – 3/16")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "내 여행 목록으로" })
        .getAttribute("href"),
    ).toBe("/");
    expect(sheet().dataset.sheet).toBe("collapsed");
    expect(layer()).toBe("sheet");

    // 키보드로 누르면 detail이 0이다. 손가락 누르기는 포인터 처리가 받는다.
    fireEvent.click(screen.getByRole("button", { name: "시트 펼치기" }));
    expect(sheet().dataset.sheet).toBe("expanded");
    expect(
      screen
        .getByRole("button", { name: "시트 접기" })
        .getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("손잡이를 위로 끌면 끄는 동안 높이를 따라가고, 놓으면 가까운 쪽으로 편다", async () => {
    const { map } = setup();
    await map();
    const handle = screen.getByRole("button", { name: "시트 펼치기" });
    const screenStyle = () =>
      document
        .querySelector<HTMLElement>(".trip-screen")!
        .style.getPropertyValue("--sheet-h");

    fireEvent.pointerDown(handle, { pointerId: 1, button: 0, clientY: 600 });
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 350 });
    expect(screenStyle()).toBe("450px");
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 350 });

    expect(sheet().dataset.sheet).toBe("expanded");
    expect(screenStyle()).toBe("");
  });

  it("+로 검색을 화면 가득 열고, 추가하면 검색을 닫고 핀 카드를 아래에 연다", async () => {
    const { doc, map } = setup({
      routes: {
        [searchUrl("gukje")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    await map();

    // 넓은 화면의 검색칸은 시트에 없다.
    expect(screen.queryByRole("searchbox", { name: "장소 검색" })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "장소 검색해서 추가" }),
    );
    expect(layer()).toBe("screen");
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "gukje",
    );
    const results = await screen.findByRole("list", { name: "검색 결과" });
    await userEvent.click(
      within(results).getByRole("button", { name: "국제시장 추가" }),
    );

    expect(readPins(doc)).toHaveLength(1);
    expect(screen.queryByRole("list", { name: "검색 결과" })).toBeNull();
    expect(layer()).toBe("card");
    expect(screen.getByRole("heading", { name: "국제시장" })).toBeTruthy();
  });

  it("검색에서 지도로 돌아가면 시트가 다시 보인다", async () => {
    const { map } = setup();
    await map();

    await userEvent.click(
      screen.getByRole("button", { name: "장소 검색해서 추가" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "지도로 돌아가기" }),
    );
    expect(layer()).toBe("sheet");
  });

  it("Day 탭은 그날 요약을 맨 위에 쓰고, 동선은 보기만 한다", async () => {
    const doc = new Y.Doc();
    const ctx = { participantId: "p-minji", origin: "test" };
    const first = createDroppedPin(
      doc,
      { position: { lat: 35.1, lng: 129.0 } },
      ctx,
    );
    const second = createDroppedPin(
      doc,
      { position: { lat: 35.11, lng: 129.0 } },
      ctx,
    );
    renamePin(doc, first, "부산역", "test");
    renamePin(doc, second, "자갈치시장", "test");
    confirmPin(doc, first, 1, ctx);
    confirmPin(doc, second, 1, ctx);
    const { map } = setup({ doc });
    await map();

    const panel = within(sheet()).getByRole("tabpanel");
    expect(within(panel).getByText("Day 1 · 2곳 · 직선 1.1km")).toBeTruthy();
    expect(
      within(panel).queryByRole("button", { name: "부산역 순서 바꾸기" }),
    ).toBeNull();
    expect(
      within(panel).getByText(
        "휴대폰에서는 순서를 보기만 해요. 순서는 넓은 화면에서 바꿔요.",
      ),
    ).toBeTruthy();
  });

  it("보기 권한이면 +가 없고, 툴바에 숙소만 있다", async () => {
    const { map } = setup({ role: "VIEW" });
    await map();

    expect(
      screen.queryByRole("button", { name: "장소 검색해서 추가" }),
    ).toBeNull();
    const toolbar = screen.getByRole("toolbar", { name: "편집" });
    expect(
      within(toolbar)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["숙소"]);
    await userEvent.click(
      within(toolbar).getByRole("button", { name: "숙소" }),
    );
    expect(layer()).toBe("screen");
  });

  it("참여자는 머리줄의 사람 단추로 열고 닫는다", async () => {
    const { map } = setup();
    await map();

    // 넓은 화면의 오른쪽 위 단추는 CSS가 숨긴다. jsdom은 CSS를 모르니 머리줄 안에서 찾는다.
    const topbar = document.querySelector<HTMLElement>(".mobile-topbar")!;
    const people = within(topbar).getByRole("button", { name: /참여자/ });
    await userEvent.click(people);
    expect(layer()).toBe("card");
    expect(people.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(people);
    expect(layer()).toBe("sheet");
  });
});
