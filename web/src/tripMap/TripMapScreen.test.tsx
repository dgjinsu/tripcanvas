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
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import type { Participant, Place, Trip } from "../api/endpoints";
import { createKakaoPin, readPins, renamePin } from "../collab/pins";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, type FakeReply } from "../test/helpers";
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
}: {
  role?: "EDIT" | "VIEW";
  routes?: Record<string, FakeReply>;
  doc?: Y.Doc;
  onUnknownParticipant?: () => void;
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
    destroy: () => undefined,
  };
  const loader = fakeMapLoader();
  render(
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
      {...(onUnknownParticipant ? { onUnknownParticipant } : {})}
    />,
  );
  const map = async () => {
    await waitFor(() => expect(loader.created()).not.toBeNull());
    return loader.created()!;
  };
  return { api, doc, mine, theirs, map };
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
    const onUnknownParticipant = vi.fn();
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
        { name: /gukje/ },
      ),
    );
    expect(screen.getByRole("button", { name: "닫기" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "장소 지우기" })).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "닫기" })).toBeNull();
  });
});
