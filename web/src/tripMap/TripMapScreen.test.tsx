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
import { ApiError } from "../api/client";
import type { Participant, Place, Trip } from "../api/endpoints";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  readPins,
  setPinCategory,
  renamePin,
  setPinMemo,
} from "../collab/pins";
import { readLegTimes, setLegTime } from "../collab/legTimes";
import { confirmPin, moveStop, setPinDay } from "../collab/route";
import { setDayStart, setPinStay } from "../collab/schedule";
import { tripMaps } from "../collab/tripDoc";
import { createTripUndo } from "../collab/undo";
import { unvote, vote } from "../collab/votes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
import type { TripFormValues } from "../trip/tripForm";
import { TripMapScreen } from "./TripMapScreen";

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

const searchUrl = (query: string, page = 1) =>
  `GET /api/places/search?${new URLSearchParams({ query, page: String(page) })}`;

const awarenessGroups: Awareness[][] = [];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const group of awarenessGroups.splice(0)) {
    destroyAwareness(...group);
  }
});

function setup({
  role = "EDIT",
  routes = {},
  doc = new Y.Doc(),
  onUnknownParticipant,
  onSaveTrip,
}: {
  role?: "EDIT" | "VIEW";
  routes?: Record<string, FakeReply>;
  doc?: Y.Doc;
  onUnknownParticipant?: () => Promise<void>;
  onSaveTrip?: (values: TripFormValues) => Promise<void>;
} = {}) {
  const api = fakeFetch({
    // 핀이 없으면 여행 지역으로 지도를 옮긴다.
    [searchUrl("busan")]: { status: 200, body: { places: [], isEnd: true } },
    "GET /api/places/address?lat=35.2&lng=129.1": {
      status: 200,
      body: { address: "부산 해운대구 우동", roadAddress: null },
    },
    ...routes,
  });
  vi.stubGlobal("fetch", api.fetch);
  const group = createAwarenessGroup(2);
  awarenessGroups.push(group);
  const [mine, theirs] = group as [Awareness, Awareness];
  const connection: TripConnection = {
    doc,
    awareness: mine,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  const screenFor = (shown: Trip) => (
    <MemoryRouter>
      <TripMapScreen
        trip={shown}
        participants={participants}
        meId="p-minji"
        token="token-a"
        readOnly={role === "VIEW"}
        connection={connection}
        state={synced}
        owner={null}
        loadMap={loader}
        {...(onUnknownParticipant ? { onUnknownParticipant } : {})}
        {...(onSaveTrip ? { onSaveTrip } : {})}
      />
    </MemoryRouter>
  );
  const { rerender } = render(screenFor(trip));
  /** 여행 정보가 바뀐 것처럼 다시 그린다 */
  const showTrip = (shown: Trip) => rerender(screenFor(shown));
  const map = async () => {
    await waitFor(() => expect(loader.created()).not.toBeNull());
    // 지도를 만든 뒤 화면이 우클릭·끌기 처리를 붙일 때까지 이펙트를 다 돌린다.
    await act(() => Promise.resolve());
    return loader.created()!;
  };
  return { api, doc, mine, theirs, map, showTrip };
}

function firePointer(target: EventTarget, type: string, x: number, y: number) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
}

const pinElement = (id: string) =>
  document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`);

describe("여행 지도 화면", () => {
  it("우클릭한 자리에 직접 핀을 만들고, 카드에서 이름을 고치고, 지운 뒤 되돌린다", async () => {
    const { doc, map } = setup();
    const view = await map();

    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    expect(pin).toMatchObject({
      kind: "dropped",
      position: { lat: 35.2, lng: 129.1 },
      category: "other",
      createdBy: "p-minji",
    });
    expect(pinElement(pin!.id)?.className).toContain("map-pin--draggable");

    // 좌표로 찾은 주소는 보여 주기만 한다.
    expect(await screen.findByText("부산 해운대구 우동")).toBeTruthy();

    const name = screen.getByLabelText("이름");
    await userEvent.type(name, "해운대 포장마차{Enter}");
    expect(readPins(doc)[0]?.name).toBe("해운대 포장마차");
    await userEvent.click(screen.getByRole("button", { name: /맛집/ }));
    expect(readPins(doc)[0]?.category).toBe("food");

    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    expect(readPins(doc)).toEqual([]);
    expect(pinElement(pin!.id)).toBeNull();

    // 입력칸 밖에서 Ctrl+Z를 누르면 지우기만 되돌린다.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(readPins(doc)).toMatchObject([
      { id: pin!.id, name: "해운대 포장마차", category: "food" },
    ]);
  });

  it("검색 결과를 미리보기로 그리고, 추가하면 장소 id와 검색어만 남긴다", async () => {
    const { doc, map } = setup({
      routes: {
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    await map();

    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "  gukje market",
    );
    const results = await screen.findByRole("list", { name: "검색 결과" });
    expect(within(results).getByText("국제시장")).toBeTruthy();
    expect(screen.getByText("장소 검색: 카카오맵 오픈 API")).toBeTruthy();
    expect(pinElement("preview:k-market")?.className).toContain(
      "map-pin--preview",
    );

    await userEvent.click(
      within(results).getByRole("button", { name: "국제시장 추가" }),
    );
    const [pin] = readPins(doc);
    // 이름·주소·좌표는 문서에 쓰지 않는다(결정 0007).
    expect(pin).toEqual({
      id: pin!.id,
      kind: "kakao",
      kakao: { placeId: "k-market", query: "gukje market" },
      category: "other",
      createdBy: "p-minji",
      createdAt: pin!.createdAt,
    });
    expect(pin!.createdAt).toBeTypeOf("number");
    expect(pinElement(pin!.id)?.getAttribute("aria-label")).toBe("국제시장");
    expect(pinElement("preview:k-market")).toBeNull();
    expect(
      within(results).getByRole("button", {
        name: "국제시장 이미 있어요. 보기",
      }),
    ).toBeTruthy();
    // 방금 넣은 장소는 다시 찾지 않고, 카드에 찾은 주소를 보여 준다.
    const card = screen
      .getByRole("heading", { name: "국제시장" })
      .closest("section")!;
    expect(within(card).getByText("부산 중구 국제시장2길")).toBeTruthy();
    expect(within(card).getByText("051-000-0000")).toBeTruthy();
  });

  it("보고 있는 Day에 바로 넣는다. 후보 탭에서는 후보로만 넣는다", async () => {
    const { doc, map } = setup({
      routes: {
        [searchUrl("gukje")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    await map();
    await userEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "gukje",
    );
    const name = "국제시장 Day 2에 바로 넣기";
    await screen.findByRole("button", { name });
    await userEvent.click(screen.getByRole("tab", { name: /^후보/ }));
    expect(screen.queryByRole("button", { name })).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    await userEvent.click(screen.getByRole("button", { name }));
    const [pin] = readPins(doc);
    expect(pin!.confirmed).toMatchObject({ by: "p-minji" });
    expect(
      within(screen.getByRole("list", { name: "Day 2 동선" })).getByText(
        "국제시장",
      ),
    ).toBeTruthy();
  });

  it("여행 지역에서 가까운 순서로 찾고, 핀에는 지역을 붙인 검색어만 남긴다. 지역을 고치면 새 지역으로 찾는다", async () => {
    const near = (query: string, lat: number, lng: number) =>
      `${searchUrl(query)}&lat=${lat}&lng=${lng}`;
    const found = { status: 200, body: { places: [market], isEnd: true } };
    const { api, doc, map, showTrip } = setup({
      routes: {
        [searchUrl("busan")]: found,
        [searchUrl("jeju")]: {
          status: 200,
          body: {
            places: [{ ...market, placeId: "j", lat: 33.4, lng: 126.5 }],
            isEnd: true,
          },
        },
        [near("gukje", 35.1, 129.03)]: found,
        [near("olle", 33.4, 126.5)]: found,
      },
    });
    await map();
    const box = screen.getByRole("searchbox", { name: "장소 검색" });
    await userEvent.type(box, "gukje");
    await userEvent.click(
      await screen.findByRole("button", { name: "국제시장 추가" }),
    );
    expect(readPins(doc)).toMatchObject([
      { kakao: { placeId: "k-market", query: "busan gukje" } },
    ]);
    expect(JSON.stringify(readPins(doc))).not.toContain("129.03");

    showTrip({ ...trip, region: "jeju" });
    await userEvent.clear(box);
    await userEvent.type(box, "olle");
    await waitFor(() =>
      expect(api.calls.at(-1)?.url).toBe(
        near("olle", 33.4, 126.5).replace("GET ", ""),
      ),
    );
  });

  describe("카카오 핀이 많은 여행을 열 때", () => {
    /**
     * 직접 핀 20개와 카카오 핀 20개. 카카오 검색은 release를 부를 때까지 답하지 않는다.
     * 한 자리에 모인 후보는 묶이므로(결정 0074) Day 없이 확정해 핀마다 그린다.
     */
    function openBigTrip() {
      const doc = new Y.Doc();
      const by = { participantId: "p-owner", origin: "remote" };
      for (let i = 0; i < 20; i += 1) {
        const dropped = createDroppedPin(
          doc,
          { position: { lat: 35.2, lng: 129.1 } },
          by,
        );
        const kakao = createKakaoPin(
          doc,
          { placeId: `k${i}`, query: `place${i}` },
          by,
        );
        confirmPin(doc, dropped, null, by);
        confirmPin(doc, kakao, null, by);
      }
      const screen = setup({ doc });
      const release: (() => void)[] = [];
      vi.stubGlobal("fetch", (url: string) => {
        const query = new URL(url, "http://x").searchParams.get("query") ?? "";
        const placeId = query.replace("place", "k");
        return new Promise<Response>((resolve) =>
          release.push(() =>
            resolve(
              Response.json({ places: [{ ...market, placeId }], isEnd: true }),
            ),
          ),
        );
      });
      const answerAll = async () => {
        await waitFor(() => {
          release.splice(0).forEach((answer) => answer());
          expect(
            document.querySelectorAll('[aria-label="국제시장"][data-pin-id]'),
          ).toHaveLength(20);
        });
      };
      return { ...screen, answerAll };
    }

    it("아는 자리로 먼저 맞추고, 다 찾으면 모두 보이게 다시 맞춘다", async () => {
      const { map, answerAll } = openBigTrip();
      const view = await map();
      expect(view.fitBounds).toHaveBeenCalledTimes(1);
      expect(view.fitBounds.mock.lastCall?.[0]).toHaveLength(20);

      await answerAll();
      await waitFor(() => expect(view.fitBounds).toHaveBeenCalledTimes(2));
      expect(view.fitBounds.mock.lastCall?.[0]).toHaveLength(40);
    });

    it("그사이 지도를 움직였으면 다시 맞추지 않는다", async () => {
      const { map, answerAll } = openBigTrip();
      const view = await map();
      act(() => view.moveTo({ lat: 35.25, lng: 129.2 }));
      await answerAll();
      expect(view.fitBounds).toHaveBeenCalledTimes(1);
    });

    it("핀을 끄는 중에 다 찾아도 지도를 옮기지 않아 놓은 자리가 그대로 써진다", async () => {
      const { map, doc, answerAll } = openBigTrip();
      const view = await map();
      const pin = readPins(doc).find((p) => p.kind === "dropped")!;
      const from = view.toPoint({ lat: 35.2, lng: 129.1 });
      const button = pinElement(pin.id)!;
      act(() => {
        firePointer(button, "pointerdown", from.x, from.y);
        firePointer(button, "pointermove", from.x + 50, from.y);
      });
      const expected = view.toLatLng({ x: from.x + 60, y: from.y });

      await answerAll();
      expect(view.fitBounds).toHaveBeenCalledTimes(1);
      act(() => {
        firePointer(button, "pointermove", from.x + 60, from.y);
        firePointer(button, "pointerup", from.x + 60, from.y);
      });
      const moved = readPins(doc).find((p) => p.id === pin.id);
      expect(moved?.kind === "dropped" && moved.position?.lng).toBeCloseTo(
        expected.lng,
      );
    });
  });

  it("남이 넣은 카카오 핀은 이 화면이 검색어로 다시 찾고, 못 찾으면 목록에만 둔다", async () => {
    const doc = new Y.Doc();
    const { api, map } = setup({
      doc,
      routes: {
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
        [searchUrl("closed shop")]: {
          status: 200,
          body: { places: [], isEnd: true },
        },
        // "closed"를 지역으로 보고도 찾아 본다(결정 0040).
        [searchUrl("closed")]: {
          status: 200,
          body: { places: [], isEnd: true },
        },
      },
    });
    await map();
    act(() => {
      createKakaoPin(
        doc,
        { placeId: "k-market", query: "gukje market" },
        { participantId: "p-owner", origin: "remote" },
      );
      createKakaoPin(
        doc,
        { placeId: "k-closed", query: "closed shop" },
        { participantId: "p-owner", origin: "remote" },
      );
    });

    await waitFor(() =>
      expect(
        document.querySelector('[aria-label="국제시장"][data-pin-id]'),
      ).not.toBeNull(),
    );
    await userEvent.click(screen.getByRole("tab", { name: "후보 2" }));
    const list = screen.getByRole("list", { name: "후보 목록" });
    expect(await within(list).findByText("위치를 찾지 못함")).toBeTruthy();
    expect(
      api.calls.filter((c) =>
        c.url.startsWith("/api/places/search?query=gukje"),
      ).length,
    ).toBe(1);
  });

  it("남이 끄는 직접 핀은 흐리게 그리고, 남이 고른 핀은 그 사람 색 테두리를 두른다", async () => {
    const { doc, theirs, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);

    act(() => {
      theirs.setLocalStateField("participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      });
      theirs.setLocalStateField("drag", {
        pinId: pin!.id,
        lat: 35.3,
        lng: 129.2,
      });
      theirs.setLocalStateField("selection", pin!.id);
    });
    const element = pinElement(pin!.id)!;
    expect(element.className).toContain("map-pin--ghost");
    expect(element.className).toContain("map-pin--selected");
    expect(element.style.getPropertyValue("--pin-ring")).toBe("#2563EB");
    expect(view.markers().find((m) => m.element === element)?.latlng).toEqual({
      lat: 35.3,
      lng: 129.2,
    });
  });

  it("내 참여자 정보와 고른 핀을 접속 상태로 보낸다", async () => {
    const { mine, theirs, doc, map } = setup();
    const view = await map();
    expect(theirs.getStates().get(mine.clientID)?.participant).toEqual({
      id: "p-minji",
      nickname: "민지",
      color: "#DB2777",
    });
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    expect(theirs.getStates().get(mine.clientID)?.selection).toBe(pin!.id);
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    expect(theirs.getStates().get(mine.clientID)?.selection).toBeNull();
  });

  it("빈 여행이면 시작 안내를 띄우고, 핀이 생기면 닫는다 (W11)", async () => {
    const { doc, map } = setup();
    const view = await map();
    const guide = screen.getByRole("region", { name: "시작 안내" });
    expect(within(guide).getByText("첫 장소를 넣어 볼까요?")).toBeTruthy();
    // 초대 링크를 볼 수 없는 사람에게는 친구 초대를 두지 않는다.
    expect(
      within(guide).queryByRole("button", { name: "친구 초대하기" }),
    ).toBeNull();

    await userEvent.click(
      within(guide).getByRole("button", { name: "검색하기" }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("searchbox", { name: "장소 검색" }),
    );

    // 검색하는 동안에는 안내가 미리보기 핀을 덮지 않게 숨긴다. 글을 지우면 다시 나온다.
    await userEvent.keyboard("gukje");
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull(),
    );
    await userEvent.clear(screen.getByRole("searchbox", { name: "장소 검색" }));
    expect(screen.getByRole("region", { name: "시작 안내" })).toBeTruthy();

    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    expect(readPins(doc)).toHaveLength(1);
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();
  });

  it("시작 안내의 붙여넣기는 붙여넣기 패널을 열고, 닫으면 다시 띄우지 않는다", async () => {
    const { map } = setup();
    await map();
    const guide = screen.getByRole("region", { name: "시작 안내" });
    await userEvent.click(
      within(guide).getByRole("button", { name: "붙여넣기" }),
    );
    const paste = screen.getByRole("region", { name: "후보 모으기" });
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();

    await userEvent.click(within(paste).getByRole("button", { name: "닫기" }));
    await userEvent.click(
      screen.getByRole("button", { name: "시작 안내 닫기" }),
    );
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();
  });

  it("보기 권한이면 빈 여행에도 시작 안내가 없다", async () => {
    const { map } = setup({ role: "VIEW" });
    await map();
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();
  });

  it("보기 권한이면 검색, 우클릭 핀, 되돌리기가 없다", async () => {
    const { doc, map } = setup({ role: "VIEW" });
    const view = await map();
    expect(screen.queryByRole("searchbox", { name: "장소 검색" })).toBeNull();
    expect(screen.queryByRole("toolbar", { name: "편집" })).toBeNull();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    expect(readPins(doc)).toEqual([]);
  });

  it("남이 이미 바꾼 단계를 되돌리면 아무것도 바꾸지 않고 알려 준다", async () => {
    const { doc, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    await userEvent.type(screen.getByLabelText("이름"), "포장마차{Enter}");

    // 다른 기기가 더 나중에 이름을 바꿨다.
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
    renamePin(other, pin!.id, "민지네 포장마차", "other-device");
    act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote"));

    await userEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    expect(readPins(doc)[0]?.name).toBe("민지네 포장마차");
    expect(
      within(screen.getByRole("toolbar", { name: "편집" })).getByRole("status")
        .textContent,
    ).toBe("다른 사람이 이미 바꾼 내용이라 그대로 뒀어요.");
  });

  it("목록에 없는 참여자가 넣은 핀을 만나면 한 번만 목록을 다시 받게 한다", async () => {
    const onUnknownParticipant = vi.fn(() => Promise.resolve());
    const { doc } = setup({ onUnknownParticipant });
    act(() => {
      createKakaoPin(
        doc,
        { placeId: "k-1", query: "gukje" },
        { participantId: "p-new", origin: "remote" },
      );
    });
    await waitFor(() => expect(onUnknownParticipant).toHaveBeenCalledTimes(1));
    act(() => {
      createKakaoPin(
        doc,
        { placeId: "k-2", query: "gukje" },
        { participantId: "p-new", origin: "remote" },
      );
    });
    expect(onUnknownParticipant).toHaveBeenCalledTimes(1);
  });

  it("Day와 후보 탭은 화살표와 Home, End로 옮기고 Tab은 고른 탭에만 멈춘다", async () => {
    setup();
    const tab = (name: RegExp) => screen.getByRole("tab", { name });
    await userEvent.click(tab(/^Day 1$/));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tab(/^Day 2$/));
    expect(tab(/^Day 2$/).getAttribute("aria-selected")).toBe("true");
    expect(tab(/^Day 2$/).tabIndex).toBe(0);
    expect(tab(/^Day 1$/).tabIndex).toBe(-1);

    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(tab(/^후보/));
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(tab(/^전체$/));
    await userEvent.keyboard("{ArrowLeft}{Home}");
    expect(tab(/^전체$/).getAttribute("aria-selected")).toBe("true");
  });

  it("보기 권한이어도 Esc로 카드를 닫는다", async () => {
    const { doc, map } = setup({ role: "VIEW" });
    await map();
    act(() => {
      createKakaoPin(
        doc,
        { placeId: "k-1", query: "gukje" },
        { participantId: "p-owner", origin: "remote" },
      );
    });
    await userEvent.click(screen.getByRole("tab", { name: "후보 1" }));
    await userEvent.click(
      within(screen.getByRole("list", { name: "후보 목록" })).getByRole(
        "button",
        { name: /^gukje(?!.*다시 찾기)/ },
      ),
    );
    expect(screen.getByRole("button", { name: "닫기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "장소 지우기" })).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "닫기" })).toBeNull();
  });

  it("끄는 동안은 접속 상태로만 보내고, 손을 떼면 문서에 한 번 쓴 뒤 drag를 비운다", async () => {
    const { doc, mine, theirs, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    const element = pinElement(pin!.id)!;
    const grab = view.toPoint({ lat: 35.2, lng: 129.1 });
    let writes = 0;
    doc.on("update", () => writes++);

    act(() => {
      firePointer(element, "pointerdown", grab.x, grab.y);
      firePointer(element, "pointermove", grab.x + 100, grab.y + 50);
    });
    const target = view.toLatLng({ x: grab.x + 100, y: grab.y + 50 });
    // 커서와 같은 제한기라 늦어도 다음 박자(50ms)에 나간다.
    await waitFor(() =>
      expect(theirs.getStates().get(mine.clientID)?.drag).toEqual({
        pinId: pin!.id,
        ...target,
      }),
    );
    expect(readPins(doc)[0]).toMatchObject({
      position: { lat: 35.2, lng: 129.1 },
    });
    expect(writes).toBe(0);

    act(() => firePointer(element, "pointerup", grab.x + 100, grab.y + 50));
    expect(readPins(doc)[0]).toMatchObject({ position: target });
    expect(writes).toBe(1);
    await waitFor(() =>
      expect(theirs.getStates().get(mine.clientID)?.drag).toBeNull(),
    );

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(readPins(doc)[0]).toMatchObject({
      position: { lat: 35.2, lng: 129.1 },
    });
  });

  it("끌기를 시작하면 검색 미리보기를 지운다", async () => {
    const { doc, map } = setup({
      routes: {
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "gukje market",
    );
    await screen.findByRole("list", { name: "검색 결과" });
    expect(pinElement("preview:k-market")).not.toBeNull();

    const grab = view.toPoint({ lat: 35.2, lng: 129.1 });
    const element = pinElement(pin!.id)!;
    act(() => {
      firePointer(element, "pointerdown", grab.x, grab.y);
      firePointer(element, "pointermove", grab.x + 40, grab.y);
    });
    expect(pinElement("preview:k-market")).toBeNull();
    expect(screen.getByRole("searchbox", { name: "장소 검색" })).toHaveProperty(
      "value",
      "",
    );
    act(() => firePointer(element, "pointerup", grab.x + 40, grab.y));
  });

  it("직접 핀 카드를 연 채 남이 끌거나 골라도 주소는 한 번만 찾는다", async () => {
    const { api, theirs, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    await screen.findByText("부산 해운대구 우동");
    act(() =>
      theirs.setLocalStateField("participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      }),
    );
    for (let i = 0; i < 10; i++) {
      act(() => {
        theirs.setLocalStateField("drag", {
          pinId: "other-pin",
          lat: 35 + i / 1000,
          lng: 129,
        });
        theirs.setLocalStateField("selection", i % 2 ? "x" : "y");
      });
    }
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
    expect(
      api.calls.filter((c) => c.url.startsWith("/api/places/address")),
    ).toHaveLength(1);
  });

  it("이름을 치는 중에 남이 이름을 바꿔도 내 초안과 포커스가 남는다", async () => {
    const { doc, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    const input = screen.getByLabelText("이름");
    await userEvent.type(input, "해운대 포장");
    act(() => {
      renamePin(doc, pin!.id, "민지가 쓴 이름", "remote");
    });
    expect(screen.getByLabelText("이름")).toBe(input);
    expect(input).toHaveProperty("value", "해운대 포장");
    expect(document.activeElement).toBe(input);

    // 칸을 벗어나면 내 초안을 쓴다. 나중에 쓴 값이 남는다.
    await userEvent.keyboard("{Enter}");
    expect(readPins(doc)[0]?.name).toBe("해운대 포장");
  });

  it("고치지 않는 칸은 남이 바꾼 값을 바로 보여 준다", async () => {
    const { doc, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    act(() => {
      setPinMemoRemote(doc, pin!.id);
    });
    expect(screen.getByLabelText("한 줄 메모")).toHaveProperty(
      "value",
      "저녁 7시 전에",
    );
  });

  it("남이 지운 핀을 남이 되돌려도 닫힌 내 카드를 다시 열지 않는다", async () => {
    const { doc, mine, theirs, map } = setup();
    const view = await map();
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const [pin] = readPins(doc);
    const other = createTripUndo(doc);
    act(() => {
      deletePin(doc, pin!.id, { participantId: "u1", origin: other.origin });
    });
    expect(screen.queryByLabelText("이름")).toBeNull();
    act(() => {
      other.undo();
    });
    expect(readPins(doc)).toHaveLength(1);
    expect(screen.queryByLabelText("이름")).toBeNull();
    expect(theirs.getStates().get(mine.clientID)?.selection).toBeNull();
  });

  it("목록 다시 받기가 실패하면 다음 변경 때 다시 묻는다", async () => {
    const onUnknownParticipant = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("서버에 닿지 못함"))
      .mockResolvedValue(undefined);
    const { doc } = setup({ onUnknownParticipant });
    act(() => {
      createDroppedPin(
        doc,
        { position: { lat: 35, lng: 129 } },
        { participantId: "p-new", origin: "remote" },
      );
    });
    await waitFor(() => expect(onUnknownParticipant).toHaveBeenCalledTimes(1));
    await act(() => Promise.resolve());
    act(() => {
      createDroppedPin(
        doc,
        { position: { lat: 35.1, lng: 129 } },
        { participantId: "p-new", origin: "remote" },
      );
    });
    await waitFor(() => expect(onUnknownParticipant).toHaveBeenCalledTimes(2));
  });
});

function setPinMemoRemote(doc: Y.Doc, pinId: string) {
  const other = new Y.Doc();
  Y.applyUpdate(other, Y.encodeStateAsUpdate(doc));
  setPinMemo(other, pinId, "저녁 7시 전에", "other-device");
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), "remote");
}

describe("투표와 확정 (F-12)", () => {
  const SPOT = { lat: 35.2, lng: 129.1 };

  function addPin(doc: Y.Doc, name: string, createdAt: number): string {
    let id = "";
    act(() => {
      id = createDroppedPin(
        doc,
        { position: SPOT, name },
        { participantId: "p-owner", origin: "remote", now: () => createdAt },
      );
    });
    return id;
  }

  async function openFromCandidates(name: RegExp) {
    await userEvent.click(screen.getByRole("tab", { name: /^후보/ }));
    // 줄 버튼 뒤에 투표 버튼("…에 투표")이 있다. 앞의 줄 버튼을 누른다.
    const [row] = within(
      screen.getByRole("list", { name: "후보 목록" }),
    ).getAllByRole("button", { name });
    await userEvent.click(row!);
  }

  it("핀 카드에서 투표하고 다시 누르면 취소한다. 표 키는 {핀 id}:{참여자 id}다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "국제시장", 1);
    await openFromCandidates(/국제시장/);

    const card = screen.getByRole("region", { name: "국제시장" });
    await userEvent.click(within(card).getByRole("button", { name: "투표" }));
    expect(tripMaps(doc).votes.has(`${id}:p-minji`)).toBe(true);
    expect(within(card).getByText("투표 1표")).toBeTruthy();

    await userEvent.click(within(card).getByRole("button", { name: "투표함" }));
    expect(tripMaps(doc).votes.size).toBe(0);
  });

  it("후보 목록은 득표순이고, 1위가 같으면 동점이에요 카드를 보여 준다", async () => {
    const { doc, map } = setup();
    await map();
    const a = addPin(doc, "흰여울문화마을", 1);
    const b = addPin(doc, "국제시장", 2);
    addPin(doc, "해운대 전통시장", 3);
    act(() => {
      vote(doc, b, "p-owner", "remote");
    });
    await userEvent.click(screen.getByRole("tab", { name: "후보 3" }));
    const list = screen.getByRole("list", { name: "후보 목록" });
    expect(
      Array.from(list.querySelectorAll("strong")).map((el) => el.textContent),
    ).toEqual(["국제시장", "흰여울문화마을", "해운대 전통시장"]);
    expect(screen.queryByText("동점이에요")).toBeNull();

    // 내가 목록에서 흰여울문화마을에 투표하면 1표씩 같아진다.
    await userEvent.click(
      within(list).getByRole("button", { name: "흰여울문화마을에 투표" }),
    );
    expect(tripMaps(doc).votes.has(`${a}:p-minji`)).toBe(true);
    expect(screen.getByText("동점이에요")).toBeTruthy();
    expect(
      screen.getByText("흰여울문화마을, 국제시장이 1표로 같아요."),
    ).toBeTruthy();
  });

  it("핀 카드를 열면 카드가 초점을 받고, 닫으면 누른 줄로 돌아간다", async () => {
    const { doc, map } = setup();
    await map();
    addPin(doc, "국제시장", 1);
    await openFromCandidates(/국제시장/);
    expect(document.activeElement).toBe(
      screen.getByRole("group", { name: "핀 카드" }),
    );

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));
    await act(() => Promise.resolve());
    expect(document.activeElement).toBe(
      within(screen.getByRole("list", { name: "후보 목록" })).getAllByRole(
        "button",
        { name: /국제시장/ },
      )[0],
    );
  });

  it("연 줄이 사라졌으면 닫을 때 여행 카드가 초점을 받는다", async () => {
    const { doc, map } = setup();
    await map();
    addPin(doc, "국제시장", 1);
    await openFromCandidates(/국제시장/);
    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    await act(() => Promise.resolve());
    expect(readPins(doc)).toHaveLength(0);
    expect(document.activeElement).toBe(document.querySelector(".trip-card"));
  });

  it("다른 곳에 글을 쓰는 동안 남이 핀을 지워 카드가 닫혀도 초점을 뺏지 않는다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "국제시장", 1);
    await openFromCandidates(/국제시장/);
    const search = screen.getByRole("searchbox", { name: "장소 검색" });
    act(() => search.focus());
    act(() => {
      deletePin(doc, id, { participantId: "u1", origin: "remote" });
    });
    await act(() => Promise.resolve());
    expect(screen.queryByRole("group", { name: "핀 카드" })).toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it("확정과 지우기 확인은 바뀐 칸으로 초점을 넘긴다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "감천문화마을", 1);
    act(() => {
      vote(doc, id, "p-owner", "remote");
    });
    await openFromCandidates(/감천문화마을/);
    const card = screen.getByRole("region", { name: "감천문화마을" });
    const press = (name: string | RegExp) =>
      userEvent.click(within(card).getByRole("button", { name }));

    await press("장소 지우기");
    expect(document.activeElement).toBe(
      within(card).getByRole("alertdialog", { name: "장소 지우기" }),
    );
    await press("취소");
    expect(document.activeElement).toBe(
      within(card).getByRole("button", { name: "장소 지우기" }),
    );

    await press("확정");
    expect(document.activeElement).toBe(
      within(card).getByRole("group", { name: "확정할 Day" }),
    );
    await press("취소");
    expect(document.activeElement).toBe(
      within(card).getByRole("button", { name: "확정" }),
    );
    await press("확정");
    await press(/^Day 2 · /);
    expect(document.activeElement).toBe(
      within(card).getByRole("group", { name: "일정" }),
    );
    await press(/^날짜/);
    await press("확정 되돌리기");
    expect(document.activeElement).toBe(
      within(card).getByRole("button", { name: "확정" }),
    );
  });

  it("핀 카드는 자주 하는 일을 위에, 장소 정보와 지우기를 아래에 둔다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "감천문화마을", 1);
    act(() => {
      setPinCategory(doc, id, "sight", "remote");
    });
    await openFromCandidates(/감천문화마을/);

    const card = screen.getByRole("region", { name: "감천문화마을" });
    expect(within(card).getByText("관광 · 후보")).toBeTruthy();
    // 이름과 카테고리는 누를 때만 고치는 칸이 나온다.
    expect(within(card).queryByLabelText("이름")).toBeNull();
    await userEvent.click(
      within(card).getByRole("button", { name: "장소 정보 고치기" }),
    );
    const order = [
      within(card).getByRole("button", { name: "투표" }),
      within(card).getByRole("button", { name: "확정" }),
      within(card).getByLabelText("한 줄 메모"),
      within(card).getByLabelText("댓글 쓰기"),
      within(card).getByLabelText("이름"),
      within(card).getByRole("button", { name: "관광" }),
      within(card).getByRole("button", { name: "장소 지우기" }),
    ];
    for (const [index, element] of order.slice(1).entries()) {
      expect(
        order[index]!.compareDocumentPosition(element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("이름이 없는 핀은 이름과 카테고리 칸이 맨 위다. 적어도 카드가 열려 있는 동안 자리를 지킨다", async () => {
    const { doc, map } = setup();
    await map();
    addPin(doc, "", 1);
    await openFromCandidates(/이름 없는 장소/);

    const panel = screen.getByRole("group", { name: "핀 카드" });
    const name = within(panel).getByLabelText("이름");
    const first = () =>
      name.compareDocumentPosition(
        within(panel).getByRole("button", { name: "투표" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(first()).toBeTruthy();
    await userEvent.type(name, "골목 떡볶이{Enter}");
    await userEvent.click(within(panel).getByRole("button", { name: "맛집" }));
    expect(readPins(doc)[0]).toMatchObject({
      name: "골목 떡볶이",
      category: "food",
    });
    expect(first()).toBeTruthy();
    expect(name.isConnected).toBe(true);
  });

  it("보기 권한의 핀 카드에는 꺼진 칸이 없다", async () => {
    const { doc, map } = setup({ role: "VIEW" });
    await map();
    const id = addPin(doc, "감천문화마을", 1);
    act(() => {
      setPinMemo(doc, id, "아침 일찍 가기", "remote");
    });
    await openFromCandidates(/감천문화마을/);

    const card = screen.getByRole("region", { name: "감천문화마을" });
    expect(within(card).queryAllByRole("textbox")).toHaveLength(0);
    expect(within(card).queryByRole("group", { name: "카테고리" })).toBeNull();
    expect(within(card).getByText("아침 일찍 가기")).toBeTruthy();
  });

  it("확정할 때 Day를 고르면 그 Day 탭에 나오고 후보에서 빠진다. 되돌리면 다시 후보다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "감천문화마을", 1);
    await openFromCandidates(/감천문화마을/);

    const card = screen.getByRole("region", { name: "감천문화마을" });
    await userEvent.click(within(card).getByRole("button", { name: "확정" }));
    await userEvent.click(
      within(card).getByRole("button", { name: /^Day 2 · / }),
    );

    expect(readPins(doc)[0]?.confirmed?.by).toBe("p-minji");
    expect(tripMaps(doc).stops.get(id)).toMatchObject({ day: 2 });
    const date = within(card).getByRole("button", { name: /^날짜\s*Day 2/ });
    expect(within(card).queryByText(/확정했어요/)).toBeNull();
    expect(screen.getByRole("tab", { name: "후보 0" })).toBeTruthy();

    await userEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    expect(
      within(screen.getByRole("list", { name: "Day 2 동선" })).getByText(
        "감천문화마을",
      ),
    ).toBeTruthy();

    await userEvent.click(date);
    expect(within(card).getByText(/확정했어요/)).toBeTruthy();
    await userEvent.click(
      within(card).getByRole("button", { name: "확정 되돌리기" }),
    );
    expect(readPins(doc)[0]?.confirmed).toBeUndefined();
    expect(tripMaps(doc).stops.size).toBe(0);
    expect(screen.getByRole("tab", { name: "후보 1" })).toBeTruthy();
  });

  it("나중에 정하기로 확정하면 후보 탭 아래 Day를 정하지 않은 확정 장소에 나온다", async () => {
    const { doc, map } = setup();
    await map();
    addPin(doc, "자갈치시장", 1);
    await openFromCandidates(/자갈치시장/);

    const card = screen.getByRole("region", { name: "자갈치시장" });
    await userEvent.click(within(card).getByRole("button", { name: "확정" }));
    await userEvent.click(
      within(card).getByRole("button", { name: "나중에 정하기" }),
    );

    expect(tripMaps(doc).stops.size).toBe(0);
    expect(
      within(
        screen.getByRole("list", { name: "Day를 정하지 않은 확정 장소" }),
      ).getByText("자갈치시장"),
    ).toBeTruthy();
  });

  it("표가 있는 후보를 지울 때는 투표한 사람을 보여 주고 한 번 더 묻는다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "민락회센터", 1);
    act(() => {
      vote(doc, id, "p-owner", "remote");
    });
    await openFromCandidates(/민락회센터/);

    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    expect(readPins(doc)).toHaveLength(1);
    expect(screen.getByText("진수가 투표한 장소예요.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(readPins(doc)).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    await userEvent.click(screen.getByRole("button", { name: "지우기" }));
    expect(readPins(doc)).toHaveLength(0);
    expect(tripMaps(doc).votes.size).toBe(0);
  });

  it("지울지 묻는 동안 남이 표를 모두 취소하면 묻지 않은 상태로 돌아간다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "민락회센터", 1);
    act(() => {
      vote(doc, id, "p-owner", "remote");
    });
    await openFromCandidates(/민락회센터/);
    await userEvent.click(screen.getByRole("button", { name: "장소 지우기" }));
    expect(screen.getByText("진수가 투표한 장소예요.")).toBeTruthy();

    act(() => {
      unvote(doc, id, "p-owner", "remote");
    });
    expect(screen.queryByText(/투표한 장소예요/)).toBeNull();
    expect(screen.getByRole("button", { name: "장소 지우기" })).toBeTruthy();
  });

  it("보기 권한이면 투표와 확정 버튼이 없고 투표한 사람만 보인다", async () => {
    const { doc, map } = setup({ role: "VIEW" });
    await map();
    const id = addPin(doc, "국제시장", 1);
    act(() => {
      vote(doc, id, "p-owner", "remote");
    });
    await openFromCandidates(/국제시장/);

    expect(
      screen.queryByRole("button", { name: /^투표함?$|에 투표/ }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "확정" })).toBeNull();
    expect(
      screen.getByText("보기 전용이라 투표와 확정은 할 수 없어요."),
    ).toBeTruthy();
    expect(
      screen.getAllByRole("img", { name: "투표한 사람: 진수" }),
    ).toHaveLength(2);
  });

  it("다른 사람의 확정이 지도 핀 모양에 바로 반영된다", async () => {
    const { doc, map } = setup();
    await map();
    const id = addPin(doc, "부산역", 1);
    expect(pinElement(id)?.className).toContain("map-pin--candidate");
    act(() => {
      confirmPin(doc, id, 1, { participantId: "p-owner", origin: "remote" });
    });
    await waitFor(() =>
      expect(pinElement(id)?.className).toContain("map-pin--stop"),
    );
    expect(pinElement(id)?.textContent).toContain("1");
  });
});

describe("붙여넣기로 후보 모으기(F-11)", () => {
  const previewRoute = "POST /api/trips/t-1/candidates/preview";
  const blog = {
    kind: "LINK",
    line: "https://blog.example.com/1",
    name: null,
    url: "https://blog.example.com/1",
    kakaoPlaceId: null,
    status: "OK",
    title: "gukje market",
    description: "시장 구경",
    imageUrl: "https://img.example.com/1.jpg",
  };
  const nameLine = (name: string) => ({
    kind: "NAME",
    line: `- ${name}`,
    name,
    url: null,
    kakaoPlaceId: null,
    status: null,
    title: null,
    description: null,
    imageUrl: null,
  });

  async function openPaste() {
    const toolbar = screen.getByRole("toolbar", { name: "편집" });
    await userEvent.click(
      within(toolbar).getByRole("button", { name: "붙여넣기" }),
    );
    return screen.getByRole("region", { name: "후보 모으기" });
  }

  it("링크 제목과 이름으로 찾고, 체크한 줄만 한 번에 넣고, 이미 있는 장소는 넣지 않는다", async () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    const otherMarket = { ...market, placeId: "k-other", name: "다른 시장" };
    const { api, map } = setup({
      doc,
      routes: {
        [previewRoute]: {
          status: 200,
          body: {
            candidates: [blog, nameLine("jagalchi"), nameLine("sijang")],
          },
        },
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
        [searchUrl("jagalchi")]: {
          status: 200,
          body: { places: [], isEnd: true },
        },
        [searchUrl("sijang")]: {
          status: 200,
          body: { places: [market, otherMarket], isEnd: true },
        },
      },
    });
    await map();
    const panel = await openPaste();

    await userEvent.type(
      within(panel).getByLabelText(/한 줄에 하나씩/),
      "https://blog.example.com/1{Enter}- jagalchi{Enter}- sijang",
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "확인하기" }),
    );

    expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({
      text: "https://blog.example.com/1\n- jagalchi\n- sijang",
    });
    // 링크 제목으로 하나를 찾아 바로 골랐다.
    const blogBox = await within(panel).findByRole("checkbox", {
      name: "gukje market 넣기",
    });
    await waitFor(() =>
      expect((blogBox as HTMLInputElement).checked).toBe(true),
    );
    expect(within(panel).getByText("시장 구경")).toBeTruthy();
    expect(await within(panel).findByText(/찾은 장소가 없어요/)).toBeTruthy();
    expect(within(panel).getByText(/2곳이 나왔어요/)).toBeTruthy();
    // 결과가 하나인 줄만 넣을 수 있다.
    expect(
      within(panel).getByRole("button", { name: "1곳을 후보에 추가" }),
    ).toBeTruthy();

    // 여럿이 나온 줄에서 첫 결과를 고르면 같은 장소라서 "이미" 넣을 줄과 겹친다. 둘째를 고른다.
    await userEvent.click(
      within(panel).getAllByRole("radio")[1] as HTMLElement,
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "2곳을 후보에 추가" }),
    );

    const pins = readPins(doc);
    expect(pins).toHaveLength(2);
    expect(pins).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "kakao",
          kakao: { placeId: "k-market", query: "gukje market" },
          sourceUrl: "https://blog.example.com/1",
          imageUrl: "https://img.example.com/1.jpg",
        }),
        expect.objectContaining({
          kind: "kakao",
          kakao: { placeId: "k-other", query: "sijang" },
        }),
      ]),
    );
    // 카카오에서 받은 이름은 문서에 없다.
    expect(pins.every((pin) => pin.name === undefined)).toBe(true);
    expect(within(panel).getByText("2곳을 넣었어요.")).toBeTruthy();
    expect(within(panel).getAllByText("넣었어요.")).toHaveLength(2);

    // 한 번에 넣은 것은 되돌리기 한 번에 사라진다.
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(readPins(doc)).toEqual([]);
    expect(undo.canUndo()).toBe(false);
    expect(
      within(panel).getAllByText("되돌렸거나 지워져서 지금은 없어요."),
    ).toHaveLength(2);
  });

  it("이미 있는 장소는 체크할 수 없고 그 핀을 보여 준다", async () => {
    const doc = new Y.Doc();
    const existing = createKakaoPin(
      doc,
      { placeId: "k-market", query: "국제시장" },
      { participantId: "p-owner", origin: "seed" },
    );
    setup({
      doc,
      routes: {
        [previewRoute]: { status: 200, body: { candidates: [blog] } },
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
        [searchUrl("국제시장")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    const panel = await openPaste();
    await userEvent.type(
      within(panel).getByLabelText(/한 줄에 하나씩/),
      "https://blog.example.com/1",
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "확인하기" }),
    );

    expect(await within(panel).findByText("이미 있어요.")).toBeTruthy();
    expect(within(panel).queryByRole("checkbox")).toBeNull();
    await userEvent.click(within(panel).getByRole("button", { name: /보기$/ }));
    expect(screen.getByRole("region", { name: /국제시장/ })).toBeTruthy();
    expect(readPins(doc).map((p) => p.id)).toEqual([existing]);
  });

  it("못 찾은 줄은 지도에서 찍은 자리에 이름과 함께 직접 핀으로 넣는다", async () => {
    const { doc, map } = setup({
      routes: {
        [previewRoute]: {
          status: 200,
          body: { candidates: [nameLine("할매 국밥")] },
        },
        [searchUrl("할매 국밥")]: {
          status: 200,
          body: { places: [], isEnd: true },
        },
      },
    });
    const view = await map();
    const panel = await openPaste();
    await userEvent.type(
      within(panel).getByLabelText(/한 줄에 하나씩/),
      "- 할매 국밥",
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "확인하기" }),
    );
    await within(panel).findByText(/찾은 장소가 없어요/);

    await userEvent.click(
      within(panel).getByRole("button", { name: /지도에서 직접 찍기$/ }),
    );
    // 찍는 동안의 우클릭은 바로 핀을 만들지 않고 이 줄의 자리가 된다.
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    expect(readPins(doc)).toEqual([]);
    expect(
      within(panel).getByText("지도에서 찍은 자리로 넣어요."),
    ).toBeTruthy();

    await userEvent.click(
      within(panel).getByRole("button", { name: "1곳을 후보에 추가" }),
    );
    expect(readPins(doc)).toMatchObject([
      {
        kind: "dropped",
        name: "할매 국밥",
        position: { lat: 35.2, lng: 129.1 },
      },
    ]);
  });

  it("다 넣은 결과는 다시 열면 입력칸부터, 남은 줄이 있으면 그 결과를 보여 준다", async () => {
    const { map } = setup({
      routes: {
        [previewRoute]: {
          status: 200,
          body: { candidates: [blog, nameLine("jagalchi")] },
        },
        [searchUrl("gukje market")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
        [searchUrl("jagalchi")]: {
          status: 200,
          body: { places: [], isEnd: true },
        },
      },
    });
    const view = await map();
    const paste = async () => {
      const panel = await openPaste();
      await userEvent.type(
        within(panel).getByLabelText(/한 줄에 하나씩/),
        "jagalchi",
      );
      await userEvent.click(
        within(panel).getByRole("button", { name: "확인하기" }),
      );
      return panel;
    };
    const close = (panel: HTMLElement) =>
      userEvent.click(within(panel).getByRole("button", { name: "닫기" }));

    let panel = await paste();
    await within(panel).findByText(/찾은 장소가 없어요/);
    await userEvent.click(
      await within(panel).findByRole("button", { name: "1곳을 후보에 추가" }),
    );
    await close(panel);
    panel = await openPaste();
    expect(within(panel).getByText(/찾은 장소가 없어요/)).toBeTruthy();

    await userEvent.click(
      within(panel).getByRole("button", { name: /지도에서 직접 찍기$/ }),
    );
    act(() => view.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    await userEvent.click(
      within(panel).getByRole("button", { name: "1곳을 후보에 추가" }),
    );
    // 넣은 직후에는 결과를 그대로 보여 준다.
    expect(within(panel).getByText("1곳을 넣었어요.")).toBeTruthy();
    await close(panel);
    panel = await openPaste();
    expect(within(panel).getByLabelText(/한 줄에 하나씩/)).toBeTruthy();
    expect(within(panel).queryByText("1곳을 넣었어요.")).toBeNull();
  });

  it("20개나 10,000자를 넘으면 보내지 않는다", async () => {
    const { api } = setup();
    const panel = await openPaste();
    const box = within(panel).getByLabelText(/한 줄에 하나씩/);
    fireEvent.change(box, {
      target: {
        value: Array.from({ length: 21 }, (_, i) => `장소 ${i}`).join("\n"),
      },
    });
    expect(within(panel).getByText(/20개까지 넣을 수 있어요/)).toBeTruthy();
    expect(
      within(panel).getByRole<HTMLButtonElement>("button", { name: "확인하기" })
        .disabled,
    ).toBe(true);
    fireEvent.change(box, { target: { value: "가".repeat(10_001) } });
    expect(within(panel).getByText(/10,000자까지/)).toBeTruthy();
    expect(api.calls.some((c) => c.method === "POST")).toBe(false);
  });
});

describe("날짜별 동선 (F-07)", () => {
  // 위도 0.01도는 약 1.1km다.
  const BUSAN = { lat: 35.1, lng: 129.0 };
  const NORTH = { lat: 35.11, lng: 129.0 };
  const FAR_NORTH = { lat: 35.13, lng: 129.0 };

  function addStop(
    doc: Y.Doc,
    name: string,
    position: { lat: number; lng: number },
    day: number | null,
    createdAt: number,
  ): string {
    let id = "";
    act(() => {
      id = createDroppedPin(
        doc,
        { position, name },
        { participantId: "p-owner", origin: "remote", now: () => createdAt },
      );
      confirmPin(doc, id, day, { participantId: "p-owner", origin: "remote" });
    });
    return id;
  }

  const pointer = (target: Element, type: string, x: number, y: number) =>
    act(() => firePointer(target, type, x, y));

  const dayList = (day: number) =>
    screen.getByRole("list", { name: `Day ${day} 동선` });
  const rowNames = (day: number) =>
    within(dayList(day))
      .getAllByRole("button", { name: /순서 바꾸기$/ })
      .map((b) => b.getAttribute("aria-label")!.replace(/ 순서 바꾸기$/, ""));

  afterEach(() => {
    // 놓을 자리 찾기에 쓰는 elementFromPoint를 테스트마다 바꿔 끼운다.
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  });

  it("Day 탭에 구간 직선 거리와 합을 적고, 지도에는 Day 색 선을 긋는다", async () => {
    const { doc, map } = setup();
    const fake = await map();
    addStop(doc, "부산역", BUSAN, 1, 1);
    addStop(doc, "초량", NORTH, 1, 2);
    addStop(doc, "범일", FAR_NORTH, 1, 3);
    addStop(doc, "해운대", NORTH, 2, 4);

    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    const list = dayList(1);
    expect(within(list).getByText("직선 1.1km")).toBeTruthy();
    expect(within(list).getByText("직선 2.2km")).toBeTruthy();
    expect(screen.getByText("직선 거리 합 3.3km")).toBeTruthy();

    // Day 1을 고른 상태다. Day 1 선은 진하게, Day 2는 점이 하나라 긋지 않는다.
    expect(fake.lines()).toEqual([
      {
        path: [BUSAN, NORTH, FAR_NORTH],
        style: { color: "#2563EB", width: 4, opacity: 1 },
      },
    ]);
    // 다른 Day의 선과 핀은 그리지 않고, 고른 Day가 보이게 지도를 맞춘다(결정 0071).
    expect(fake.fitBounds.mock.lastCall?.[0]).toHaveLength(3);
    await userEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    expect(fake.lines()).toEqual([]);
    const ids = readPins(doc).map((p) => p.id);
    expect(ids.map((id) => pinElement(id) !== null)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(fake.fitBounds.mock.lastCall?.[0]).toEqual([NORTH]);

    await userEvent.click(screen.getByRole("tab", { name: "전체" }));
    expect(ids.every((id) => pinElement(id) !== null)).toBe(true);
    expect(fake.fitBounds.mock.lastCall?.[0]).toHaveLength(4);
  });

  it("끄는 중에 남이 다른 Day로 옮겨도 핀이 남고 놓은 자리가 써진다", async () => {
    const { doc, map } = setup();
    const fake = await map();
    const id = addStop(doc, "초량", NORTH, 1, 1);
    addStop(doc, "부산역", BUSAN, 1, 2);
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    const from = fake.toPoint(NORTH);
    const button = pinElement(id)!;
    pointer(button, "pointerdown", from.x, from.y);
    pointer(button, "pointermove", from.x + 50, from.y);
    act(() => {
      setPinDay(doc, id, 2, "remote");
    });
    const expected = fake.toLatLng({ x: from.x + 60, y: from.y });
    pointer(button, "pointermove", from.x + 60, from.y);
    pointer(button, "pointerup", from.x + 60, from.y);
    const moved = readPins(doc).find((p) => p.id === id);
    expect(moved?.kind === "dropped" && moved.position?.lng).toBeCloseTo(
      expected.lng,
    );
    expect(tripMaps(doc).stops.get(id)).toMatchObject({ day: 2 });
    // 손을 떼면 Day 1의 지도에서 사라진다.
    expect(pinElement(id)).toBeNull();
  });

  it("손잡이에서 화살표를 누르면 한 칸 옮기고, 포커스를 지키고, 되돌리기 한 번에 돌아간다", async () => {
    const { doc, map } = setup();
    await map();
    addStop(doc, "부산역", BUSAN, 1, 1);
    addStop(doc, "초량", NORTH, 1, 2);
    addStop(doc, "범일", FAR_NORTH, 1, 3);
    expect(rowNames(1)).toEqual(["부산역", "초량", "범일"]);

    const grip = screen.getByRole("button", { name: "범일 순서 바꾸기" });
    grip.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(rowNames(1)).toEqual(["부산역", "범일", "초량"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "범일 순서 바꾸기",
    );
    expect(screen.getByText("범일: 2번째로 옮겼어요.")).toBeTruthy();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(rowNames(1)).toEqual(["범일", "부산역", "초량"]);

    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(rowNames(1)).toEqual(["부산역", "범일", "초량"]);
  });

  it("후보 탭의 Day가 없는 확정 장소를 Day 탭으로 끌어 넣는다. 끄는 동안은 문서에 쓰지 않는다", async () => {
    const { doc, map } = setup();
    await map();
    addStop(doc, "부산역", BUSAN, 2, 1);
    const loose = addStop(doc, "자갈치시장", NORTH, null, 2);
    await userEvent.click(screen.getByRole("tab", { name: /^후보/ }));

    const row = within(
      screen.getByRole("list", { name: "Day를 정하지 않은 확정 장소" }),
    ).getByText("자갈치시장");
    const grip = row.closest("li")!.querySelector(".route-grip")!;
    const day2 = screen.getByRole("tab", { name: "Day 2" });
    document.elementFromPoint = vi.fn(() => day2);
    const updates = vi.fn();
    doc.on("update", updates);

    pointer(grip, "pointerdown", 10, 10);
    pointer(grip, "pointermove", 40, 40);
    pointer(grip, "pointermove", 50, 50);
    expect(day2.className).toContain("drop-over");
    expect(document.querySelector(".route-drag-ghost")?.textContent).toBe(
      "자갈치시장",
    );
    expect(updates).not.toHaveBeenCalled();

    pointer(grip, "pointerup", 50, 50);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(tripMaps(doc).stops.get(loose)).toMatchObject({ day: 2 });
    expect(document.querySelector(".route-drag-ghost")).toBeNull();

    await userEvent.click(day2);
    expect(rowNames(2)).toEqual(["부산역", "자갈치시장"]);
  });

  it("Day 목록 안에서 끌어 두 줄 사이에 놓는다. Esc를 누르면 놓지 않는다", async () => {
    const { doc, map } = setup();
    await map();
    addStop(doc, "부산역", BUSAN, 1, 1);
    addStop(doc, "초량", NORTH, 1, 2);
    addStop(doc, "범일", FAR_NORTH, 1, 3);
    const rows = [...dayList(1).querySelectorAll("li.route-row")];
    rows.forEach((row, i) =>
      vi
        .spyOn(row, "getBoundingClientRect")
        .mockReturnValue(new DOMRect(0, 100 + i * 40, 200, 40)),
    );
    document.elementFromPoint = vi.fn(() => rows[0]!);
    const grip = screen.getByRole("button", { name: "범일 순서 바꾸기" });

    // Esc로 취소하면 쓰지 않는다. 누르면 손잡이에 포커스가 간다.
    pointer(grip, "pointerdown", 10, 190);
    expect(document.activeElement).toBe(grip);
    pointer(grip, "pointermove", 10, 130);
    expect(dayList(1).querySelector(".route-drop-line")).not.toBeNull();
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    pointer(grip, "pointerup", 10, 130);
    expect(rowNames(1)).toEqual(["부산역", "초량", "범일"]);

    // 부산역(가운데 120)과 초량(가운데 160) 사이에 놓는다.
    pointer(grip, "pointerdown", 10, 190);
    pointer(grip, "pointermove", 10, 130);
    pointer(grip, "pointerup", 10, 130);
    expect(rowNames(1)).toEqual(["부산역", "범일", "초량"]);
    expect(readPins(doc)).toHaveLength(3);
  });

  it("끄는 사이 남이 그 줄을 다른 Day로 옮겨도 손을 떼면 끝나고, 놓은 자리를 따른다", async () => {
    const { doc, map } = setup();
    await map();
    addStop(doc, "부산역", BUSAN, 1, 1);
    const moving = addStop(doc, "초량", NORTH, 1, 2);
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    const day2 = screen.getByRole("tab", { name: "Day 2" });
    document.elementFromPoint = vi.fn(() => day2);
    const grip = screen.getByRole("button", { name: "초량 순서 바꾸기" });

    pointer(grip, "pointerdown", 10, 10);
    pointer(grip, "pointermove", 40, 40);
    // 남이 그 핀을 Day 3으로 옮겨 손잡이가 사라진다. 손을 떼는 이벤트는 다른 요소로 간다.
    act(() => {
      tripMaps(doc).stops.set(moving, { day: 3, order: "a0" });
    });
    expect(
      screen.queryByRole("button", { name: "초량 순서 바꾸기" }),
    ).toBeNull();
    pointer(document.body, "pointerup", 40, 40);

    expect(tripMaps(doc).stops.get(moving)).toMatchObject({ day: 2 });
    expect(document.querySelector(".route-drag-ghost")).toBeNull();

    // 다음 끌기도 된다.
    const next = screen.getByRole("button", { name: "부산역 순서 바꾸기" });
    pointer(next, "pointerdown", 10, 10);
    pointer(next, "pointermove", 40, 40);
    expect(document.querySelector(".route-drag-ghost")?.textContent).toBe(
      "부산역",
    );
    pointer(next, "pointerup", 40, 40);
    await userEvent.click(day2);
    expect(rowNames(2)).toEqual(["초량", "부산역"]);
  });

  it("보기 권한이면 손잡이와 끌기 안내가 없다", async () => {
    const { doc, map } = setup({ role: "VIEW" });
    await map();
    addStop(doc, "부산역", BUSAN, 1, 1);
    addStop(doc, "초량", NORTH, 1, 2);
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));

    expect(
      within(dayList(1)).queryAllByRole("button", { name: /순서 바꾸기$/ }),
    ).toHaveLength(0);
    expect(screen.getByText("직선 거리 합 1.1km")).toBeTruthy();
  });
});

describe("여행 설정의 기본 정보 고치기 (결정 0033, 0036)", () => {
  it("편집 권한이면 설정에서 고치고, 줄이는 기간 밖의 장소를 알린다", async () => {
    const user = userEvent.setup();
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: { lat: 35.2, lng: 129.1 }, name: "해운대" },
      { participantId: "p-owner", origin: "remote" },
    );
    confirmPin(doc, id, 3, { participantId: "p-owner", origin: "remote" });
    const onSaveTrip = vi.fn(() => Promise.resolve());
    setup({ doc, onSaveTrip });

    expect(
      screen.getByRole("link", { name: "내 여행" }).getAttribute("href"),
    ).toBe("/");
    await user.click(screen.getByRole("button", { name: "설정" }));
    const form = screen.getByRole("form", { name: "기본" });
    expect(within(form).getByLabelText<HTMLInputElement>("제목").value).toBe(
      "부산 2박 3일",
    );

    const end = within(form).getByLabelText("끝 날짜");
    await user.clear(end);
    await user.type(end, "2026-03-15");
    expect(
      within(form).getByText(
        "Day 3의 장소 1곳이 기간 밖으로 나가요. 후보 탭의 'Day를 정하지 않은 확정 장소'에 보여요.",
      ),
    ).toBeTruthy();

    await user.click(within(form).getByRole("button", { name: "저장" }));
    expect(onSaveTrip).toHaveBeenCalledWith({
      title: "부산 2박 3일",
      startDate: "2026-03-14",
      endDate: "2026-03-15",
      region: "busan",
      country: "KR",
      timeZone: "",
    });
    await waitFor(() =>
      expect(screen.queryByRole("form", { name: "기본" })).toBeNull(),
    );
  });

  it("설정을 연 뒤 남이 바꾼 칸은 되돌리지 않고 내가 고친 칸만 보낸다", async () => {
    const user = userEvent.setup();
    const onSaveTrip = vi.fn(() => Promise.resolve());
    const { showTrip } = setup({ onSaveTrip });
    await user.click(screen.getByRole("button", { name: "설정" }));
    showTrip({ ...trip, title: "부산 여행" });
    const form = screen.getByRole("form", { name: "기본" });
    expect(
      within(form).getByText(/설정을 연 뒤 다른 사람이 여행 정보를 바꿨어요/),
    ).toBeTruthy();
    const region = within(form).getByLabelText("지역");
    await user.clear(region);
    await user.type(region, "해운대");
    await user.click(within(form).getByRole("button", { name: "저장" }));
    expect(onSaveTrip).toHaveBeenCalledWith({
      title: "부산 여행",
      startDate: "2026-03-14",
      endDate: "2026-03-16",
      region: "해운대",
      country: "KR",
      timeZone: "",
    });
  });

  it("기간을 줄이면 기간 밖 Day의 장소가 Day를 정하지 않은 확정 장소로 가고, 늘리면 돌아온다", async () => {
    const user = userEvent.setup();
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: { lat: 35.2, lng: 129.1 }, name: "해운대" },
      { participantId: "p-owner", origin: "remote" },
    );
    confirmPin(doc, id, 3, { participantId: "p-owner", origin: "remote" });
    const { showTrip } = setup({ doc });
    await user.click(screen.getByRole("tab", { name: "Day 3" }));
    expect(
      screen.getByRole("list", { name: "Day 3 동선" }).textContent,
    ).toContain("해운대");

    showTrip({ ...trip, endDate: "2026-03-15" });
    // 고른 Day 3이 없어지면 마지막 Day를 보여 준다.
    expect(
      screen.getByRole("tab", { name: "Day 2" }).getAttribute("aria-selected"),
    ).toBe("true");
    await user.click(screen.getByRole("tab", { name: /^후보/ }));
    expect(
      screen.getByRole("list", { name: "Day를 정하지 않은 확정 장소" })
        .textContent,
    ).toContain("해운대");

    showTrip(trip);
    await user.click(screen.getByRole("tab", { name: "Day 3" }));
    expect(
      screen.getByRole("list", { name: "Day 3 동선" }).textContent,
    ).toContain("해운대");
  });

  it("저장이 실패하면 폼에 안내하고 닫지 않는다", async () => {
    const user = userEvent.setup();
    const onSaveTrip = vi.fn(() =>
      Promise.reject(new ApiError(403, "FORBIDDEN", null)),
    );
    setup({ onSaveTrip });
    await user.click(screen.getByRole("button", { name: "설정" }));
    await user.click(screen.getByRole("button", { name: "저장" }));
    expect(
      await screen.findByText("보기 권한으로는 여행 정보를 고칠 수 없어요."),
    ).toBeTruthy();
    expect(screen.getByRole("form", { name: "기본" })).toBeTruthy();
  });

  it("보기 권한이면 설정 단추가 없다", () => {
    setup({ role: "VIEW", onSaveTrip: () => Promise.resolve() });
    expect(screen.queryByRole("button", { name: "설정" })).toBeNull();
  });
});

describe("구간 이동 시간", () => {
  // 위도 0.01도는 약 1.1km다. 두 자리 사이의 위도 차이로 시간을 정한다(0.01도마다 10분).
  const at = (n: number) => ({ lat: 35 + n / 100, lng: 129 });
  type Point = ReturnType<typeof at>;
  const url = (mode: "walk" | "transit", from: Point, to: Point) =>
    `GET /api/places/travel-time?${new URLSearchParams({
      mode,
      fromLat: String(from.lat),
      fromLng: String(from.lng),
      toLat: String(to.lat),
      toLng: String(to.lng),
    })}`;
  const reply = (seconds: number | null) => ({
    status: 200,
    body: {
      status: seconds === null ? "NO_ROUTE" : "OK",
      seconds,
      meters: seconds === null ? null : 100,
      transfers: null,
    },
  });
  const routesFor = (count: number) => {
    const routes: Record<string, FakeReply> = {};
    for (let from = 0; from < count; from++) {
      for (let to = 0; to < count; to++) {
        if (from !== to) {
          const seconds = Math.abs(from - to) * 600;
          routes[url("transit", at(from), at(to))] = reply(seconds);
          routes[url("walk", at(from), at(to))] = reply(seconds * 2);
        }
      }
    }
    return routes;
  };

  function addStop(doc: Y.Doc, name: string, n: number, day = 1): string {
    let id = "";
    act(() => {
      const ctx = { participantId: "p-owner", origin: "remote", now: () => n };
      id = createDroppedPin(doc, { position: at(n), name }, ctx);
      confirmPin(doc, id, day, ctx);
    });
    return id;
  }

  async function openTrip(
    routes: Record<string, FakeReply> = routesFor(4),
    role: "EDIT" | "VIEW" = "EDIT",
  ) {
    const { api, doc, map } = setup({ routes, role });
    await map();
    const ids = ["가", "나", "다", "라"].map((name, n) =>
      addStop(doc, name, n),
    );
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    const asked = () =>
      api.calls
        .map((call) => `${call.method} ${call.url}`)
        .filter((call) => call.includes("travel-time"));
    // 카카오 값만 본다. 편집 권한이면 구간마다 붙는 `시간 적기`(결정 0104)는 아래 시험이 따로 본다.
    const gaps = () =>
      [...document.querySelectorAll(".trip-card .route-gap")].map((gap) =>
        gap.textContent?.replace(/( · )?시간 적기$/, ""),
      );
    return { doc, ids, asked, gaps };
  }
  const showAll = () =>
    screen.queryByRole("button", { name: "이동 시간 보기" });

  it("누르기 전에는 부르지 않고 화면 글도 그대로다", async () => {
    const { asked, gaps } = await openTrip();
    expect(gaps()).toEqual(["직선 1.1km", "직선 1.1km", "직선 1.1km"]);
    await userEvent.click(screen.getByRole("button", { name: "걷기" }));
    await userEvent.click(screen.getByRole("button", { name: "대중교통" }));
    expect(asked()).toEqual([]);
    expect(screen.queryByText("이동 시간: 카카오맵")).toBeNull();
  });

  it("누르면 이 Day의 구간만 부르고, 구간 시간과 합, 출처를 적는다. 문서는 그대로다", async () => {
    const { doc, asked, gaps } = await openTrip();
    addStop(doc, "내일 1", 0, 2);
    addStop(doc, "내일 2", 2, 2);
    const updates = vi.fn();
    doc.on("update", updates);

    await userEvent.click(showAll()!);
    await screen.findByText(/이동 약 30분/);
    expect(gaps()).toEqual([
      "직선 1.1km · 대중교통 10분",
      "직선 1.1km · 대중교통 10분",
      "직선 1.1km · 대중교통 10분",
    ]);
    expect(screen.getByText("직선 거리 합 3.3km · 이동 약 30분")).toBeTruthy();
    expect(screen.getByText("이동 시간: 카카오맵")).toBeTruthy();
    expect(showAll()).toBeNull();
    expect(asked()).toEqual([
      url("transit", at(0), at(1)),
      url("transit", at(1), at(2)),
      url("transit", at(2), at(3)),
    ]);
    expect(updates).not.toHaveBeenCalled();

    // 걷기로 바꾸면 다시 눌러야 부른다.
    await userEvent.click(screen.getByRole("button", { name: "걷기" }));
    expect(gaps()[0]).toBe("직선 1.1km");
    expect(asked()).toHaveLength(3);
    await userEvent.click(showAll()!);
    await screen.findByText(/이동 약 1시간/);
    // 이미 본 종류로 돌아오면 부르지 않고 보여 준다.
    await userEvent.click(screen.getByRole("button", { name: "대중교통" }));
    expect(gaps()[0]).toBe("직선 1.1km · 대중교통 10분");
    expect(asked()).toHaveLength(6);
  });

  it("남이 순서를 바꾸면 바뀐 구간만 단추로 돌아가고 저절로 부르지 않는다", async () => {
    const { doc, ids, asked, gaps } = await openTrip();
    await userEvent.click(showAll()!);
    await screen.findByText(/이동 약 30분/);

    // 가 나 다 라 → 가 나 라 다
    act(() => {
      moveStop(doc, ids[2]!, 1, ids[3]!, null, "remote");
    });
    expect(gaps()).toEqual([
      "직선 1.1km · 대중교통 10분",
      "직선 2.2km · 이동 시간 보기",
      "직선 1.1km · 이동 시간 보기",
    ]);
    expect(screen.queryByText(/이동 약/)).toBeNull();
    expect(asked()).toHaveLength(3);

    await userEvent.click(
      screen.getByRole("button", { name: "라까지 이동 시간 보기" }),
    );
    await waitFor(() => expect(gaps()[1]).toBe("직선 2.2km · 대중교통 20분"));
    expect(asked().slice(3)).toEqual([url("transit", at(1), at(3))]);

    // 원래대로 돌리면 이미 아는 값을 쓴다.
    act(() => {
      moveStop(doc, ids[2]!, 1, ids[1]!, ids[3]!, "remote");
    });
    expect(screen.getByText(/이동 약 30분/)).toBeTruthy();
    expect(asked()).toHaveLength(4);
  });

  it("경로가 없는 구간은 그렇게 적고 하루 합을 적지 않는다", async () => {
    const { gaps } = await openTrip({
      ...routesFor(4),
      [url("transit", at(1), at(2))]: reply(null),
    });
    await userEvent.click(showAll()!);
    await waitFor(() =>
      expect(gaps()).toEqual([
        "직선 1.1km · 대중교통 10분",
        "직선 1.1km · 대중교통 경로 없음",
        "직선 1.1km · 대중교통 10분",
      ]),
    );
    expect(screen.queryByText(/이동 약/)).toBeNull();
    expect(showAll()).toBeNull();
  });

  it("실패한 구간만 다시 부른다", async () => {
    let broken = true;
    const { asked } = await openTrip({
      ...routesFor(4),
      [url("transit", at(1), at(2))]: () =>
        broken
          ? {
              status: 502,
              body: { status: 502, code: "KAKAO_UNAVAILABLE", title: "" },
            }
          : reply(600),
    });
    await userEvent.click(showAll()!);
    const retry = await screen.findByRole("button", {
      name: "다까지 이동 시간 다시 보기",
    });
    expect(asked()).toHaveLength(3);
    broken = false;
    await userEvent.click(retry);
    expect(await screen.findByText(/이동 약 30분/)).toBeTruthy();
    expect(asked()).toHaveLength(4);
  });

  it("하루 한도를 다 썼으면 알리고, 걷기는 따로 볼 수 있다", async () => {
    const full = {
      status: 429,
      body: { status: 429, code: "ROUTE_QUOTA_EXCEEDED", title: "" },
    };
    const { gaps } = await openTrip({
      ...routesFor(4),
      [url("transit", at(0), at(1))]: full,
      [url("transit", at(1), at(2))]: full,
      [url("transit", at(2), at(3))]: full,
    });
    await userEvent.click(showAll()!);
    expect(
      await screen.findByText(
        "오늘은 이동 시간을 더 볼 수 없어요. 내일 다시 볼 수 있어요.",
      ),
    ).toBeTruthy();
    expect(gaps()).toEqual(["직선 1.1km", "직선 1.1km", "직선 1.1km"]);
    await userEvent.click(screen.getByRole("button", { name: "걷기" }));
    expect(screen.queryByText(/오늘은 이동 시간을/)).toBeNull();
    await userEvent.click(showAll()!);
    expect(await screen.findByText(/이동 약 1시간/)).toBeTruthy();
  });

  it("보기 권한도 볼 수 있다", async () => {
    await openTrip(routesFor(4), "VIEW");
    await userEvent.click(showAll()!);
    expect(
      await screen.findByText("직선 거리 합 3.3km · 이동 약 30분"),
    ).toBeTruthy();
  });

  describe("사람이 적는 구간 시간(결정 0104)", () => {
    const writeButton = (label: string) =>
      screen.getByRole("button", { name: `${label}까지 이동 시간 적기` });
    const editButton = (label: string) =>
      screen.getByRole("button", { name: `${label}까지 이동 시간 고치기` });
    const rawGaps = () =>
      [...document.querySelectorAll(".trip-card .route-gap")].map(
        (gap) => gap.textContent,
      );

    it("구간마다 적고 고치고 지운다. 문서의 값이라 카카오를 부르지 않는다", async () => {
      const { doc, ids, asked } = await openTrip();
      expect(rawGaps()).toEqual([
        "직선 1.1km · 시간 적기",
        "직선 1.1km · 시간 적기",
        "직선 1.1km · 시간 적기",
      ]);

      await userEvent.click(writeButton("나"));
      const editor = screen.getByRole("group", { name: "나까지 이동 시간" });
      const field = within(editor).getByRole("textbox", {
        name: "걸리는 시간",
      });
      expect(document.activeElement).toBe(field);
      await userEvent.click(
        within(editor).getByRole("button", { name: "택시" }),
      );
      await userEvent.type(field, "25분{Enter}");
      expect([...readLegTimes(doc)]).toEqual([
        [`${ids[0]}>${ids[1]}`, { minutes: 25, mode: "taxi" }],
      ]);
      expect(rawGaps()[0]).toBe("직선 1.1km · 택시 25분 (적은 시간) 고치기");
      expect(document.activeElement).toBe(editButton("나"));

      // 고치기: 수단을 빼고 시간을 바꾼다.
      await userEvent.click(editButton("나"));
      const again = screen.getByRole("group", { name: "나까지 이동 시간" });
      await userEvent.click(
        within(again).getByRole("button", { name: "택시" }),
      );
      const input = within(again).getByRole("textbox", { name: "걸리는 시간" });
      expect((input as HTMLInputElement).value).toBe("25분");
      await userEvent.clear(input);
      await userEvent.type(input, "1시간 10분");
      await userEvent.click(
        within(again).getByRole("button", { name: "나까지 이동 시간 저장" }),
      );
      expect(readLegTimes(doc).get(`${ids[0]}>${ids[1]}`)).toEqual({
        minutes: 70,
        mode: null,
      });
      expect(rawGaps()[0]).toBe(
        "직선 1.1km · 이동 1시간 10분 (적은 시간) 고치기",
      );

      // 읽을 수 없는 글은 쓰지 않고 알린다.
      await userEvent.click(editButton("나"));
      const bad = screen.getByRole("textbox", { name: "걸리는 시간" });
      await userEvent.clear(bad);
      await userEvent.type(bad, "오래{Enter}");
      expect(screen.getByRole("alert").textContent).toContain(
        "24시간까지 적을 수 있어요",
      );
      expect(readLegTimes(doc).get(`${ids[0]}>${ids[1]}`)?.minutes).toBe(70);

      await userEvent.click(
        screen.getByRole("button", { name: "나까지 이동 시간 지우기" }),
      );
      expect(readLegTimes(doc).size).toBe(0);
      expect(rawGaps()[0]).toBe("직선 1.1km · 시간 적기");
      expect(asked()).toEqual([]);
    });

    it("적은 구간은 카카오 값보다 앞서고, 카카오에 묻지 않는다. 지우면 받아 둔 카카오 값이 보인다", async () => {
      const { doc, ids, asked, gaps } = await openTrip();
      act(() => {
        setLegTime(
          doc,
          ids[1]!,
          ids[2]!,
          { minutes: 25, mode: "taxi" },
          "remote",
        );
      });
      await userEvent.click(showAll()!);
      // 10분 + 25분(적음) + 10분
      await screen.findByText("직선 거리 합 3.3km · 이동 약 45분");
      expect(asked()).toEqual([
        url("transit", at(0), at(1)),
        url("transit", at(2), at(3)),
      ]);
      expect(gaps()[1]).toBe("직선 1.1km · 택시 25분 (적은 시간) 고치기");

      // 모두 적으면 "약"을 붙이지 않는다.
      act(() => {
        for (const [from, to] of [
          [0, 1],
          [2, 3],
        ] as const) {
          setLegTime(
            doc,
            ids[from]!,
            ids[to]!,
            { minutes: 5, mode: null },
            "r",
          );
        }
      });
      expect(screen.getByText("직선 거리 합 3.3km · 이동 35분")).toBeTruthy();
      expect(screen.queryByText("이동 시간: 카카오맵")).toBeNull();

      act(() => {
        setLegTime(doc, ids[2]!, ids[3]!, null, "remote");
      });
      expect(gaps()[2]).toBe("직선 1.1km · 대중교통 10분");
      expect(asked()).toHaveLength(2);
    });

    it("남이 적은 값으로 모두에게 같은 도착 시각을 센다", async () => {
      const { doc, ids } = await openTrip();
      act(() => {
        setDayStart(doc, 1, 9 * 60, "remote");
        setPinStay(doc, ids[0]!, 60, "remote");
        setLegTime(doc, ids[0]!, ids[1]!, { minutes: 25, mode: null }, "r");
      });
      expect(screen.getByText("10:25 도착")).toBeTruthy();
    });

    it("순서가 바뀌어 다른 구간이 되면 쓰던 칸을 닫고 쓰지 않는다", async () => {
      const { doc, ids } = await openTrip();
      await userEvent.click(writeButton("나"));
      await userEvent.type(
        screen.getByRole("textbox", { name: "걸리는 시간" }),
        "30",
      );
      // 가 나 다 라 → 가 다 나 라. 나 앞의 구간은 이제 다 → 나다.
      act(() => {
        moveStop(doc, ids[2]!, 1, ids[0]!, ids[1]!, "remote");
      });
      expect(screen.queryByRole("textbox", { name: "걸리는 시간" })).toBeNull();
      expect(readLegTimes(doc).size).toBe(0);
    });

    it("손잡이로 순서를 바꾼 뒤 쓰는 칸의 포커스를 남의 변경이 손잡이로 뺏지 않는다", async () => {
      const { doc, ids } = await openTrip();
      screen.getByRole("button", { name: "라 순서 바꾸기" }).focus();
      await userEvent.keyboard("{ArrowUp}");
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "라 순서 바꾸기" }),
      );
      await userEvent.click(writeButton("나"));
      const field = screen.getByRole("textbox", { name: "걸리는 시간" });
      await userEvent.type(field, "30");
      act(() => {
        setLegTime(doc, ids[1]!, ids[3]!, { minutes: 5, mode: null }, "r");
      });
      expect(rawGaps()[1]).toBe("직선 2.2km · 이동 5분 (적은 시간) 고치기");
      expect(document.activeElement).toBe(field);
    });

    it("보기 권한은 적은 값을 보기만 한다", async () => {
      const { doc, ids } = await openTrip(routesFor(4), "VIEW");
      act(() => {
        setLegTime(doc, ids[0]!, ids[1]!, { minutes: 25, mode: "car" }, "r");
      });
      expect(rawGaps()).toEqual([
        "직선 1.1km · 차 25분 (적은 시간)",
        "직선 1.1km",
        "직선 1.1km",
      ]);
      expect(
        screen.queryByRole("button", { name: /이동 시간 (적기|고치기)$/ }),
      ).toBeNull();
    });
  });

  it("장소가 하나뿐인 Day에는 단추가 없고, 보드에는 직선 거리만 있다", async () => {
    const { doc } = await openTrip();
    addStop(doc, "혼자", 0, 2);
    await userEvent.click(showAll()!);
    await screen.findByText(/이동 약 30분/);
    await userEvent.click(screen.getByRole("tab", { name: "Day 2" }));
    expect(showAll()).toBeNull();
    expect(screen.queryByRole("group", { name: "이동 방법" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /보드 보기/ }));
    const board = screen.getByRole("region", { name: "보드" });
    expect(within(board).queryByText(/대중교통|이동/)).toBeNull();
    expect(within(board).getAllByText(/직선/).length).toBeGreaterThan(0);
  });
});
