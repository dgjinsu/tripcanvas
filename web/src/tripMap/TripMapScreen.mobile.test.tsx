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
import { setPresenceField } from "../presence/awareness";
import { createDroppedPin, readPins, renamePin } from "../collab/pins";
import { confirmPin } from "../collab/route";
import { readLegTimes } from "../collab/legTimes";
import type {
  ConnectionState,
  TripConnection,
} from "../realtime/tripConnection";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeMapLoader } from "../test/fakeMapView";
import { SEOUL_POSITION, seoulJpeg } from "../test/exifJpeg";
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
  state = synced,
}: {
  state?: ConnectionState;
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
  const [mine, peer] = group as [Awareness, Awareness];
  const reconnect = vi.fn();
  const connection: TripConnection = {
    doc,
    awareness: mine,
    getState: () => state,
    reconnect,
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
        state={state}
        owner={null}
        loadMap={loader}
      />
    </MemoryRouter>,
  );
  const map = async () => {
    await waitFor(() => expect(loader.created()).not.toBeNull());
    await act(() => Promise.resolve());
    return loader.created()!;
  };
  return { doc, map, peer, reconnect };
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
    expect(screenStyle()).toBe("462px");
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
    const view = await map();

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
    // 머리줄(72)과 카드(600의 60%) 사이의 가운데다.
    expect(view.toPoint(market)).toEqual({
      x: expect.closeTo(400, 3) as number,
      y: expect.closeTo((72 + 240) / 2, 3) as number,
    });
  });

  it("지도의 핀을 누르면 카드에 가려질 때만 지도를 옮긴다. 따라가는 중이면 옮기지 않는다", async () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: { lat: 35.1, lng: 129.03 } },
      { participantId: "p-minji", origin: "test" },
    );
    const { map, peer } = setup({ doc });
    const view = await map();
    const pin = { lat: 35.1, lng: 129.03 };
    const tap = async () => {
      await userEvent.click(
        document.querySelector<HTMLElement>(`[data-pin-id="${id}"]`)!,
      );
      expect(layer()).toBe("card");
    };
    const putPinAt = (y: number) =>
      act(() => {
        const { center } = view.getView();
        const at = view.toPoint(pin);
        const moved = view.toLatLng({ x: at.x, y: at.y - y + 300 });
        view.moveTo({ lat: moved.lat, lng: center.lng });
      });

    putPinAt(400);
    await tap();
    expect(view.toPoint(pin).y).toBeCloseTo(156, 3);
    await userEvent.click(screen.getByRole("button", { name: "닫기" }));

    putPinAt(120);
    await tap();
    expect(view.toPoint(pin).y).toBeCloseTo(120, 3);

    const topbar = document.querySelector<HTMLElement>(".mobile-topbar")!;
    act(() =>
      setPresenceField(peer, "participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      }),
    );
    await userEvent.click(
      within(topbar).getByRole("button", { name: /참여자/ }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "진수 화면 따라가기",
      }),
    );
    putPinAt(400);
    await tap();
    expect(view.toPoint(pin).y).toBeCloseTo(400, 3);
    expect(screen.getByRole("status", { name: "따라가기" })).toBeTruthy();
  });

  it("길게 눌러 만든 핀이 카드에 가려질 자리면 손을 뗀 뒤에 지도를 옮긴다", async () => {
    const { doc, map } = setup();
    const view = await map();
    const press = (y: number) => {
      act(() => {
        fireEvent.pointerDown(view.container, { pointerId: 1 });
        view.fireContextMenu(view.toLatLng({ x: 400, y }));
      });
      expect(layer()).toBe("card");
      const pin = readPins(doc).at(-1)!;
      return () => {
        const at = pin.kind === "dropped" ? pin.position : null;
        return view.toPoint(at!).y;
      };
    };
    const wait = () =>
      act(() => new Promise((resolve) => setTimeout(resolve, 200)));

    const low = press(450);
    await wait();
    expect(low()).toBeCloseTo(450, 3);
    fireEvent.pointerUp(window, { pointerId: 1 });
    await wait();
    expect(low()).toBeCloseTo(156, 3);

    // 가려지지 않는 자리면 그대로 둔다.
    const high = press(130);
    fireEvent.pointerUp(window, { pointerId: 1 });
    await wait();
    expect(high()).toBeCloseTo(130, 3);
  });

  it("핀을 보고 있는 사람을 따라가면 닫힌 카드가 아니라 접은 시트에 맞춰 비켜 둔다", async () => {
    const doc = new Y.Doc();
    const pin = { lat: 35.1, lng: 129.03 };
    const id = createDroppedPin(
      doc,
      { position: pin },
      { participantId: "p-minji", origin: "test" },
    );
    const { map, peer } = setup({ doc });
    const view = await map();
    act(() => {
      setPresenceField(peer, "participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      });
      setPresenceField(peer, "view", { kind: "pin", pinId: id, level: 4 });
    });
    const topbar = document.querySelector<HTMLElement>(".mobile-topbar")!;
    await userEvent.click(
      within(topbar).getByRole("button", { name: /참여자/ }),
    );
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "진수 화면 따라가기",
      }),
    );
    expect(layer()).toBe("sheet");
    // 머리줄(72)과 시트·툴바(212 + 72) 사이의 가운데다.
    expect(view.toPoint(pin).y).toBeCloseTo((72 + 600 - 284) / 2, 3);
  });

  it("결과를 눌러 검색을 닫으면 미리보기를 남기고, 고르지 않고 돌아가면 지운다", async () => {
    const { map } = setup({
      routes: {
        [searchUrl("gukje")]: {
          status: 200,
          body: { places: [market], isEnd: true },
        },
      },
    });
    const view = await map();
    const open = () =>
      userEvent.click(
        screen.getByRole("button", { name: "장소 검색해서 추가" }),
      );
    await open();
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 검색" }),
      "gukje",
    );
    const results = await screen.findByRole("list", { name: "검색 결과" });
    await userEvent.click(within(results).getByText("국제시장"));
    expect(layer()).toBe("sheet");
    expect(view.markers()).toHaveLength(1);

    await open();
    await userEvent.click(
      screen.getByRole("button", { name: "지도로 돌아가기" }),
    );
    expect(layer()).toBe("sheet");
    expect(view.markers()).toHaveLength(0);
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
    expect(
      within(panel).getByText("Day 1 · 3월 14일(토) · 2곳 · 직선 1.1km"),
    ).toBeTruthy();
    expect(
      within(panel).queryByRole("button", { name: "부산역 순서 바꾸기" }),
    ).toBeNull();
    expect(
      within(panel).getByText(
        "휴대폰에서는 줄을 끌어 옮길 수 없어요. 순서는 넓은 화면에서 바꿔요.",
      ),
    ).toBeTruthy();
  });

  it("순서는 못 바꿔도 구간 이동 시간은 시트에서 적는다(결정 0104)", async () => {
    const doc = new Y.Doc();
    const ctx = { participantId: "p-minji", origin: "test" };
    const [first, second] = [35.1, 35.11].map((lat) =>
      createDroppedPin(doc, { position: { lat, lng: 129.0 } }, ctx),
    ) as [string, string];
    renamePin(doc, first, "부산역", "test");
    renamePin(doc, second, "자갈치시장", "test");
    confirmPin(doc, first, 1, ctx);
    confirmPin(doc, second, 1, ctx);
    const { map } = setup({ doc });
    await map();

    const panel = within(sheet()).getByRole("tabpanel");
    await userEvent.click(
      within(panel).getByRole("button", {
        name: "자갈치시장까지 이동 시간 적기",
      }),
    );
    const editor = within(panel).getByRole("group", {
      name: "자갈치시장까지 이동 시간",
    });
    await userEvent.click(
      within(editor).getByRole("button", { name: "대중교통" }),
    );
    await userEvent.type(
      within(editor).getByRole("textbox", { name: "걸리는 시간" }),
      "15분",
    );
    await userEvent.click(
      within(editor).getByRole("button", {
        name: "자갈치시장까지 이동 시간 저장",
      }),
    );
    expect([...readLegTimes(doc)]).toEqual([
      [`${first}>${second}`, { minutes: 15, mode: "transit" }],
    ]);
    expect(within(panel).getByText(/대중교통 15분/)).toBeTruthy();
  });

  it("보기 권한이면 +가 없고, 툴바에 준비물과 가계부와 정할 것과 숙소만 있다", async () => {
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
    ).toEqual(["준비물", "가계부", "정할 것 2", "숙소"]);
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

  it("화면 밖 커서의 이름표는 지금 떠 있는 시트나 카드 위에 붙는다", async () => {
    const doc = new Y.Doc();
    doc.transact(() => {
      createDroppedPin(
        doc,
        { position: { lat: 35.1, lng: 129.03 } },
        { participantId: "p-minji", origin: "test" },
      );
    });
    const { map, peer } = setup({ doc });
    const view = await map();
    const height = view.container.clientHeight;
    act(() => {
      setPresenceField(peer, "participant", {
        id: "p-owner",
        nickname: "진수",
        color: "#2563EB",
      });
      setPresenceField(peer, "cursor", {
        ...view.toLatLng({ x: 100, y: height + 2000 }),
        t: 1,
      });
    });
    const cursorY = () =>
      Number(
        /, (-?[\d.]+)px\)/.exec(
          document.querySelector<HTMLElement>(".remote-cursor--edge")!.style
            .transform,
        )?.[1],
      );
    expect(cursorY()).toBe(height - 302);

    const topbar = document.querySelector<HTMLElement>(".mobile-topbar")!;
    await userEvent.click(
      within(topbar).getByRole("button", { name: /참여자/ }),
    );
    expect(layer()).toBe("card");
    expect(cursorY()).toBeCloseTo(height * 0.4 - 18, 5);
  });

  it("빈 여행 안내의 검색하기는 검색 화면을 열고, 휴대폰에 맞는 말로 안내한다", async () => {
    const { map } = setup();
    await map();
    const guide = screen.getByRole("region", { name: "시작 안내" });
    expect(within(guide).queryByText(/왼쪽 위|우클릭/)).toBeNull();
    expect(within(guide).getByText("지도를 길게 눌러 찍기")).toBeTruthy();

    await userEvent.click(
      within(guide).getByRole("button", { name: "검색하기" }),
    );
    expect(layer()).toBe("screen");
    expect(document.activeElement).toBe(
      screen.getByRole("searchbox", { name: "장소 검색" }),
    );
  });

  it("검색은 Esc로 닫고 연 단추로 초점을 돌려준다. 글이 있으면 글부터 지운다", async () => {
    const { map } = setup();
    await map();
    const add = screen.getByRole("button", { name: "장소 검색해서 추가" });
    await userEvent.click(add);
    const input = screen.getByRole<HTMLInputElement>("searchbox", {
      name: "장소 검색",
    });
    await userEvent.type(input, "a");
    await userEvent.keyboard("{Escape}");
    expect(input.value).toBe("");
    expect(layer()).toBe("screen");
    await userEvent.keyboard("{Escape}");
    expect(layer()).toBe("sheet");
    expect(document.activeElement).toBe(add);
  });

  it("붙여넣기 줄의 지도를 누르면 패널을 가리고 그 자리를 보여 주고, 돌아가면 그 줄이 그대로다", async () => {
    const other = {
      ...market,
      placeId: "k-other",
      name: "다른 시장",
      lat: 35.2,
    };
    const name = (text: string) => ({
      kind: "NAME",
      line: `- ${text}`,
      name: text,
      url: null,
      kakaoPlaceId: null,
      status: null,
      title: null,
      description: null,
      imageUrl: null,
    });
    const { map } = setup({
      routes: {
        "POST /api/trips/t-1/candidates/preview": {
          status: 200,
          body: { candidates: [name("sijang")] },
        },
        [searchUrl("sijang")]: {
          status: 200,
          body: { places: [market, other], isEnd: true },
        },
      },
    });
    const view = await map();
    await userEvent.click(
      within(screen.getByRole("toolbar", { name: "편집" })).getByRole(
        "button",
        { name: "붙여넣기" },
      ),
    );
    const panel = screen.getByRole("region", { name: "후보 모으기" });
    await userEvent.type(
      within(panel).getByLabelText(/한 줄에 하나씩/),
      "- sijang",
    );
    await userEvent.click(
      within(panel).getByRole("button", { name: "확인하기" }),
    );
    expect(await within(panel).findByText(/2곳이 나왔어요/)).toBeTruthy();

    // 고르기만 하면 패널을 가리지 않는다.
    await userEvent.click(within(panel).getAllByRole("radio")[0]!);
    expect(layer()).toBe("screen");

    const showOther = within(panel).getByRole("button", {
      name: "다른 시장 지도에서 보기",
    });
    await userEvent.click(showOther);
    expect(layer()).toBe("peek");
    // 패널은 숨기기만 한다. 확인 중인 줄과 고른 결과가 남는다.
    expect(screen.getByRole("region", { name: "후보 모으기" })).toBe(panel);
    // 머리줄(72)과 돌아가기 단추(600 - 68) 사이의 가운데다.
    expect(view.toPoint(other)).toEqual({
      x: expect.closeTo(400, 3) as number,
      y: expect.closeTo((72 + 532) / 2, 3) as number,
    });
    const back = screen.getByRole("button", { name: "붙여넣기로 돌아가기" });
    expect(document.activeElement).toBe(back);

    await userEvent.click(back);
    expect(layer()).toBe("screen");
    expect(
      screen.queryByRole("button", { name: "붙여넣기로 돌아가기" }),
    ).toBeNull();
    expect(
      (within(panel).getAllByRole("radio")[0] as HTMLInputElement).checked,
    ).toBe(true);
    expect(document.activeElement).toBe(showOther);
  });

  it("사진으로 찾은 줄의 지도도 패널을 가리고 보여 준다. 다 읽은 뒤 첫 자리로 옮길 때는 가리지 않는다", async () => {
    const { map } = setup();
    const view = await map();
    await userEvent.click(
      within(screen.getByRole("toolbar", { name: "편집" })).getByRole(
        "button",
        { name: "붙여넣기" },
      ),
    );
    const panel = screen.getByRole("region", { name: "후보 모으기" });
    fireEvent.change(within(panel).getByLabelText("사진 파일"), {
      target: {
        files: [new File([seoulJpeg()], "seoul.jpg", { type: "image/jpeg" })],
      },
    });
    const list = await within(panel).findByRole("list", {
      name: "사진에서 찾은 곳",
    });
    expect(layer()).toBe("screen");

    act(() => view.moveTo({ lat: 35.1, lng: 129.03 }));
    await userEvent.click(
      within(list).getByRole("button", { name: "1번째 곳 지도에서 보기" }),
    );
    expect(layer()).toBe("peek");
    expect(view.toPoint(SEOUL_POSITION).y).toBeCloseTo((72 + 532) / 2, 3);

    await userEvent.click(
      screen.getByRole("button", { name: "붙여넣기로 돌아가기" }),
    );
    expect(layer()).toBe("screen");
    expect(within(panel).getByRole("list", { name: "사진에서 찾은 곳" })).toBe(
      list,
    );
  });

  it("화면 가득 연 패널 안에서 끊김을 알리고 다시 연결할 수 있다", async () => {
    const { map, reconnect } = setup({
      state: { ...synced, status: "disconnected" },
    });
    await map();
    for (const [open, name] of [
      ["붙여넣기", "붙여넣기"],
      ["숙소", "숙소 비교"],
      ["장소 검색해서 추가", "장소 검색"],
    ] as const) {
      const toolbar = screen.getByRole("toolbar", { name: "편집" });
      await userEvent.click(
        open === "장소 검색해서 추가"
          ? screen.getByRole("button", { name: open })
          : within(toolbar).getByRole("button", { name: open }),
      );
      const panel = screen.getByRole("group", { name });
      expect(
        within(panel).getByRole("status", { name: "연결 상태" }).textContent,
      ).toContain("이 기기에 남아 있어요");
      await userEvent.click(
        within(panel).getByRole("button", { name: "지금 연결" }),
      );
      await userEvent.keyboard("{Escape}");
    }
    expect(reconnect).toHaveBeenCalledTimes(3);
  });

  it("이어져 있고 편집 권한이면 패널에 상태 띠가 없고, 보기 권한이면 보기 전용이라고 적는다", async () => {
    const { map } = setup();
    await map();
    const openLodging = () =>
      userEvent.click(
        within(screen.getByRole("toolbar", { name: "편집" })).getByRole(
          "button",
          { name: "숙소" },
        ),
      );
    await openLodging();
    expect(document.querySelector(".panel-status")).toBeNull();
    cleanup();

    const viewer = setup({ role: "VIEW" });
    await viewer.map();
    await openLodging();
    expect(
      within(screen.getByRole("group", { name: "숙소 비교" })).getByRole(
        "status",
        { name: "권한" },
      ).textContent,
    ).toBe("보기 전용으로 보고 있어요");
  });
});
