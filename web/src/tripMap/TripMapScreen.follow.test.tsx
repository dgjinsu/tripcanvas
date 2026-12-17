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
import { createDroppedPin, createKakaoPin, readPins } from "../collab/pins";
import { setPresenceField, type PresenceView } from "../presence/awareness";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import {
  createAwarenessGroup,
  destroyAwareness,
  leave,
} from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { MOBILE_QUERY } from "./mobileSheet";
import { TripMapScreen } from "./TripMapScreen";

// 따라가기(결정 0048)를 화면에서 본다. 판단은 presence/followSession.test.ts가 본다.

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
  roadAddress: null,
  phone: null,
  lat: 35.10123,
  lng: 129.02987,
  placeUrl: "https://place.map.kakao.com/k-market",
};
const region: Place = {
  ...market,
  placeId: "k-busan",
  lat: 35.17977,
  lng: 129.07505,
};
const synced: ConnectionState = {
  status: "synced",
  readOnly: false,
  localLoaded: true,
};

const groups: Awareness[][] = [];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const group of groups.splice(0)) {
    destroyAwareness(...group);
  }
});

/** 나는 민지다. 진수의 기기 한 대가 함께 들어와 있다 */
async function setup({
  role = "EDIT",
  doc = new Y.Doc(),
  phone = false,
}: { role?: "EDIT" | "VIEW"; doc?: Y.Doc; phone?: boolean } = {}) {
  if (phone) {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === MOBILE_QUERY,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }
  // 지역의 좌표가 붙은 검색도 검색어만 보고 답한다.
  vi.stubGlobal("fetch", (url: string) => {
    const query = new URL(url, "http://x").searchParams.get("query");
    const places =
      query === "busan" ? [region] : query === "gukje" ? [market] : [];
    return Promise.resolve(Response.json({ places, isEnd: true }));
  });
  const group = createAwarenessGroup(2);
  groups.push(group);
  const [mine, jinsu] = group as [Awareness, Awareness];
  setPresenceField(jinsu, "participant", {
    id: "p-owner",
    nickname: "진수",
    color: "#2563EB",
  });
  const connection: TripConnection = {
    doc,
    awareness: mine,
    getState: () => synced,
    subscribe: () => () => undefined,
    reconnect: () => undefined,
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
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  await waitFor(() => expect(loader.created()).not.toBeNull());
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  const map = loader.created()!;
  return {
    doc,
    map,
    jinsu,
    /** 진수의 화면에 보이는 내 접속 상태 */
    seen: () => jinsu.getStates().get(mine.clientID) ?? {},
    jinsuView: (view: PresenceView | null) =>
      act(() => setPresenceField(jinsu, "view", view)),
    followMe: () =>
      act(() => setPresenceField(jinsu, "following", mine.clientID)),
  };
}

const followButton = () =>
  screen.getByRole("button", { name: "진수 화면 따라가기" });
const bar = () => screen.queryByRole("status", { name: "따라가기" });
const THERE = { lat: 35.2, lng: 129.1 };

describe("따라가기", () => {
  it("아바타를 누르면 그 사람의 지도를 따라가고, 띠와 테두리를 보여 준다", async () => {
    const { map, jinsu, jinsuView, seen } = await setup();
    await userEvent.click(followButton());
    expect(seen().following).toBe(jinsu.clientID);
    expect(bar()?.textContent).toContain("진수 화면을 따라가는 중");
    expect(document.querySelector(".follow-frame")).toBeTruthy();

    jinsuView({ kind: "free", ...THERE, level: 4 });
    expect(map.getView()).toEqual({ center: THERE, level: 4 });
    expect(bar()).toBeTruthy();

    await userEvent.click(
      screen.getByRole("button", { name: "그만 따라가기" }),
    );
    expect(bar()).toBeNull();
    expect(document.querySelector(".follow-frame")).toBeNull();
    expect(seen().following).toBeNull();
    jinsuView({ kind: "free", lat: 36, lng: 128, level: 4 });
    expect(map.getView().center).toEqual(THERE);
  });

  it("지도를 끌거나 Esc를 누르면 멈춘다. 글을 쓰는 중의 Esc는 멈추지 않는다", async () => {
    const { map } = await setup();
    await userEvent.click(followButton());
    act(() => map.userDrag(THERE));
    expect(bar()).toBeNull();

    await userEvent.click(followButton());
    fireEvent.keyDown(screen.getByRole("searchbox", { name: "장소 검색" }), {
      key: "Escape",
    });
    expect(bar()).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(bar()).toBeNull();
  });

  it("핀을 따라갈 때는 이 화면이 찾은 위치로 옮긴다", async () => {
    const doc = new Y.Doc();
    const id = createKakaoPin(
      doc,
      { placeId: "k-market", query: "gukje" },
      { participantId: "p-owner", origin: "remote" },
    );
    const { map, jinsuView } = await setup({ doc });
    await userEvent.click(followButton());
    jinsuView({ kind: "pin", pinId: id, level: 3 });
    await waitFor(() =>
      expect(map.getView()).toEqual({
        center: { lat: market.lat, lng: market.lng },
        level: 3,
      }),
    );
  });

  it("보드 보기를 열면 멈추고, 보드에서 시작하면 지도로 돌아온다", async () => {
    await setup();
    await userEvent.click(followButton());
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    expect(document.querySelector(".follow-frame")).toBeNull();

    await userEvent.click(followButton());
    expect(screen.getByRole("button", { name: "보드 보기" })).toBeTruthy();
    expect(bar()).toBeTruthy();
  });

  it("내가 보드를 보는 동안에도 나를 따라오는 사람을 알린다", async () => {
    const { followMe } = await setup();
    followMe();
    await userEvent.click(screen.getByRole("button", { name: "보드 보기" }));
    expect(bar()?.textContent).toBe("진수가 내 화면을 보고 있어요");
  });

  it("상대가 나가면 멈추고 알린다", async () => {
    const { jinsu } = await setup();
    const mine = groups[0]![0]!;
    await userEvent.click(followButton());
    act(() => leave(jinsu, [mine]));
    expect(bar()?.textContent).toBe(
      "진수 화면과 연결이 끊겨 따라가기를 멈췄어요.",
    );
  });

  it("보기 권한도 따라가고, 남이 따라오는 것을 안다", async () => {
    const { map, jinsuView, followMe, seen } = await setup({ role: "VIEW" });
    await userEvent.click(followButton());
    jinsuView({ kind: "free", ...THERE, level: 4 });
    expect(map.getView().center).toEqual(THERE);

    act(() => map.userDrag({ lat: 35.3, lng: 129.2 }));
    followMe();
    expect(bar()?.textContent).toBe("진수가 내 화면을 보고 있어요");
    expect(seen().view).toEqual({
      kind: "free",
      lat: 35.3,
      lng: 129.2,
      level: 4,
    });
  });

  it("휴대폰은 참여자 목록에서 시작한다. 시작하면 목록을 닫는다", async () => {
    const { map, jinsuView } = await setup({ phone: true });
    const open = document.querySelector<HTMLElement>(".mobile-people")!;
    await userEvent.click(open);
    const dialog = screen.getByRole("dialog");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "진수 화면 따라가기" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    jinsuView({ kind: "free", ...THERE, level: 4 });
    expect(map.getView().center).toEqual(THERE);

    await userEvent.click(open);
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "진수 화면 그만 따라가기",
      }),
    ).toBeTruthy();
  });

  it("직접 핀을 끄는 중에 상대 지도가 움직여도 놓은 자리가 그대로 써진다", async () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: THERE },
      { participantId: "p-owner", origin: "remote" },
    );
    const { map, jinsuView } = await setup({ doc });
    await userEvent.click(followButton());
    const pin = document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)!;
    const fire = (type: string, x: number, y: number) =>
      act(() => {
        pin.dispatchEvent(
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
      });
    const from = map.toPoint(THERE);
    fire("pointerdown", from.x, from.y);
    fire("pointermove", from.x + 50, from.y);
    const expected = map.toLatLng({ x: from.x + 60, y: from.y });
    jinsuView({ kind: "free", lat: 36, lng: 128, level: 4 });
    fire("pointermove", from.x + 60, from.y);
    fire("pointerup", from.x + 60, from.y);
    const moved = readPins(doc)[0];
    expect(moved?.kind === "dropped" && moved.position?.lng).toBeCloseTo(
      expected.lng,
    );
    // 손을 떼면 따라간다.
    await waitFor(() =>
      expect(map.getView().center).toEqual({ lat: 36, lng: 128 }),
    );
  });
});

describe("카카오 좌표는 접속 상태로 나가지 않는다", () => {
  it("여행 지역, 검색 결과, 핀으로 옮겨도 좌표 대신 이유를 보낸다", async () => {
    const doc = new Y.Doc();
    const { map, seen, followMe, jinsu } = await setup({ doc });
    const sent: string[] = [];
    jinsu.on("change", () => sent.push(JSON.stringify(seen())));
    await waitFor(() => expect(map.getView().center.lat).toBe(region.lat));
    followMe();
    expect(seen().view ?? null).toBeNull();

    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "gukje",
    );
    const results = await screen.findByRole("list", { name: "검색 결과" });
    await userEvent.click(within(results).getByText("국제시장"));
    expect(map.getView().center.lat).toBe(market.lat);
    act(() => map.userZoom(3));
    await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
    expect(seen().view ?? null).toBeNull();

    await userEvent.click(
      within(results).getByRole("button", { name: "국제시장 추가" }),
    );
    const id = readPins(doc)[0]!.id;
    await waitFor(() =>
      expect(seen().view).toEqual({ kind: "pin", pinId: id, level: 3 }),
    );

    const all = sent.join("\n");
    for (const place of [market, region]) {
      expect(all).not.toContain(String(place.lat));
      expect(all).not.toContain(String(place.lng));
    }
  });
});
