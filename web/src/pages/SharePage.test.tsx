// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PastedCandidate } from "../api/endpoints";
import { createKakaoPin, deletePin, readPins } from "../collab/pins";
import { page, place, searchRoute } from "../places/testPlaces";
import { PHOTO_HEAD_BYTES } from "../photos/photoExif";
import { keptRanges } from "../share/shareKeep";
import { heifWithExif, seoulTiff } from "../test/exifHeif";
import { seoulJpeg, SEOUL_POSITION } from "../test/exifJpeg";
import { fakeConnection } from "../test/fakeConnection";
import { fakeFetch, makeToken, problem, type FakeReply } from "../test/helpers";
import { renderApp } from "../test/renderApp";

vi.mock("../realtime/tripConnection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectTrip: (await import("../test/fakeConnection")).fakeConnection
    .connectTrip,
}));

vi.mock("../map/kakaoMapView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadKakaoMap: (await import("../test/fakeMapView")).fakeMapLoader(),
}));

const URL = "https://blog.example.com/1";

function trip(id: string, title: string) {
  return {
    id,
    title,
    startDate: "2027-03-14",
    endDate: "2027-03-16",
    region: "부산",
  };
}

const participants = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
];

function preview(fields: Partial<PastedCandidate> = {}): FakeReply {
  return {
    status: 200,
    body: {
      candidates: [
        {
          kind: "LINK",
          line: URL,
          name: null,
          url: URL,
          kakaoPlaceId: null,
          status: "OK",
          title: "자갈치시장",
          description: null,
          imageUrl: "https://img.example.com/1.jpg",
          ...fields,
        },
      ],
    },
  };
}

function tripRoutes(id: string, title: string): Record<string, FakeReply> {
  return {
    [`GET /api/trips/${id}`]: { status: 200, body: trip(id, title) },
    [`GET /api/trips/${id}/participants`]: { status: 200, body: participants },
    [`POST /api/trips/${id}/candidates/preview`]: preview(),
  };
}

const FOUND = {
  [searchRoute("자갈치시장", 1)]: page([place("1", "자갈치시장")], true),
};

function join(id: string, role: "EDIT" | "VIEW" = "EDIT") {
  localStorage.setItem(
    `tripcanvas.token.${id}`,
    makeToken({ trip: id, sub: "p-minji", role }),
  );
}

function open(
  routes: Record<string, FakeReply>,
  params: Record<string, string> = { text: URL },
) {
  const api = fakeFetch({
    "GET /api/trips": problem(401, "UNAUTHORIZED"),
    ...FOUND,
    ...routes,
  });
  vi.stubGlobal("fetch", api.fetch);
  renderApp(`/share?${new URLSearchParams(params)}`);
  return api;
}

const addButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "후보로 넣기" });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.cookie = "XSRF-TOKEN=; max-age=0";
  fakeConnection.reset();
});

describe("공유로 후보 넣기", () => {
  it("여행이 하나면 바로 고르고, 누른 뒤 서버가 받으면 넣었다고 알린다", async () => {
    join("t-1");
    open(tripRoutes("t-1", "부산 2박 3일"));

    expect(
      (
        await screen.findByRole<HTMLInputElement>("radio", {
          name: /부산 2박 3일/,
        })
      ).checked,
    ).toBe(true);
    expect(await screen.findByText("부산 해운대구 중동 1")).toBeTruthy();
    // 문서를 맞추기 전에는 누를 수 없다.
    expect(addButton().disabled).toBe(true);
    fakeConnection.emit({ status: "synced", localLoaded: true });
    expect(addButton().disabled).toBe(false);
    expect(screen.getByText("넣으면 진수 화면에도 바로 보여요.")).toBeTruthy();
    // 누르기 전에는 문서에 쓰지 않는다.
    expect(readPins(fakeConnection.lastDoc())).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "맛집" }));
    fakeConnection.setUnsent(true);
    await userEvent.click(addButton());
    expect(readPins(fakeConnection.lastDoc())).toMatchObject([
      {
        kind: "kakao",
        kakao: { placeId: "1", query: "자갈치시장" },
        category: "food",
        sourceUrl: URL,
        imageUrl: "https://img.example.com/1.jpg",
        createdBy: "p-minji",
      },
    ]);
    expect(
      screen.getByRole("button", { name: "보내는 중이에요" }),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "여행으로 가기" })).toBeNull();

    fakeConnection.setUnsent(false);
    expect(screen.getByText(/후보를 부산 2박 3일에\s*넣었어요/)).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "여행으로 가기" }));
    expect(screen.getByTestId("location").textContent).toBe("/trips/t-1");
  });

  it("여행이 여럿이면 고른 여행에만 연결한다", async () => {
    join("t-1");
    join("t-2");
    open({ ...tripRoutes("t-1", "부산"), ...tripRoutes("t-2", "강릉") });
    const radio = await screen.findByRole("radio", { name: /강릉/ });
    expect(screen.getByText("어느 여행에 넣을지 골라 주세요.")).toBeTruthy();
    expect(fakeConnection.connectTrip).not.toHaveBeenCalled();

    await userEvent.click(radio);
    await screen.findByText("부산 해운대구 중동 1");
    expect(fakeConnection.connectTrip).toHaveBeenCalledTimes(1);
    expect(fakeConnection.connectTrip).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: "t-2", waitForLocal: true }),
    );
  });

  it("같은 장소가 있으면 이미 있다고 알리고 넣지 않는다", async () => {
    join("t-1");
    open(tripRoutes("t-1", "부산"));
    await screen.findByText("부산 해운대구 중동 1");
    const doc = fakeConnection.lastDoc();
    act(() => {
      createKakaoPin(
        doc,
        { placeId: "1", query: "자갈치", category: "food" },
        { participantId: "p-owner", origin: Symbol("남") },
      );
    });
    fakeConnection.emit({ status: "synced" });
    expect(screen.getByText(/이미 있어요/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "후보로 넣기" })).toBeNull();
    expect(readPins(doc)).toHaveLength(1);
  });

  it("못 찾으면 이름을 다시 적어 찾는다", async () => {
    join("t-1");
    open({
      ...tripRoutes("t-1", "부산"),
      "POST /api/trips/t-1/candidates/preview": preview({
        status: "FAILED",
        title: null,
        imageUrl: null,
      }),
    });
    await screen.findByText(/링크를 읽지 못했어요/);
    fakeConnection.emit({ status: "synced" });
    expect(addButton().disabled).toBe(true);
    await userEvent.type(
      screen.getByRole("searchbox", { name: "장소 이름" }),
      "자갈치시장{Enter}",
    );
    await screen.findByText("부산 해운대구 중동 1");
    expect(addButton().disabled).toBe(false);
  });

  it("여러 곳이 나오면 하나를 골라야 넣을 수 있다", async () => {
    join("t-1");
    open({
      ...tripRoutes("t-1", "부산"),
      [searchRoute("자갈치시장", 1)]: page(
        [place("1", "자갈치시장"), place("2", "자갈치역")],
        true,
      ),
    });
    const second = await screen.findByRole("radio", { name: /자갈치역/ });
    fakeConnection.emit({ status: "synced" });
    expect(addButton().disabled).toBe(true);
    await userEvent.click(second);
    expect(addButton().disabled).toBe(false);
  });

  it("여러 곳 가운데 지역에서 이름이 같은 곳을 골랐으면 그렇게 알린다", async () => {
    join("t-1");
    const center = place("r", "부산");
    const near = `${searchRoute("자갈치시장", 1)}&lat=${center.lat}&lng=${center.lng}`;
    open({
      ...tripRoutes("t-1", "부산"),
      [searchRoute("부산", 1)]: page([center], true),
      [near]: page([place("1", "자갈치시장"), place("2", "자갈치역")], true),
    });
    expect(
      await screen.findByText(/2곳 가운데 이름이 같은 곳을 골랐어요/),
    ).toBeTruthy();
    fakeConnection.emit({ status: "synced" });
    expect(addButton().disabled).toBe(false);

    // 사람이 고르면 안내를 거둔다.
    await userEvent.click(
      screen.getByRole("button", { name: "다른 곳이에요" }),
    );
    await userEvent.click(screen.getByRole("radio", { name: /자갈치역/ }));
    expect(screen.queryByText(/이름이 같은 곳을 골랐어요/)).toBeNull();
  });

  it("넣은 뒤 끊기면 이 기기에 남았다고 알리고 다시 연결할 수 있다", async () => {
    join("t-1");
    open(tripRoutes("t-1", "부산"));
    await screen.findByText("부산 해운대구 중동 1");
    fakeConnection.emit({ status: "synced", localLoaded: true });
    fakeConnection.setUnsent(true);
    await userEvent.click(addButton());
    fakeConnection.emit({ status: "disconnected" });
    expect(screen.getByText(/이 기기에 남아 있고/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "지금 연결" }));
    expect(fakeConnection.reconnect).toHaveBeenCalled();

    // 보내지 못한 채 닫으려 하면 한 번 더 묻는다.
    await userEvent.click(screen.getByRole("link", { name: "닫기" }));
    expect(screen.getByTestId("location").textContent).toContain("/share");
    expect(screen.getByRole("link", { name: "그래도 닫기" })).toBeTruthy();

    // 서버가 받은 뒤에는 다시 연결하느라 셈이 돌아가도 넣은 것이다.
    fakeConnection.emit({ status: "synced" });
    fakeConnection.setUnsent(false);
    expect(screen.getByText(/넣었어요/)).toBeTruthy();
    fakeConnection.emit({ status: "disconnected" });
    fakeConnection.setUnsent(true);
    expect(screen.getByText(/넣었어요/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "그래도 닫기" })).toBeNull();
  });

  it("보내기 전에 토큰을 새로 받으면 새 문서에 핀이 있을 때만 넣었다고 한다", async () => {
    document.cookie = "XSRF-TOKEN=x";
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-old" }),
    );
    open({
      ...tripRoutes("t-1", "부산"),
      "GET /api/trips": {
        status: 200,
        body: [{ ...trip("t-1", "부산"), pinCount: 0, participants }],
      },
      "POST /api/trips/t-1/token": {
        status: 200,
        body: { participantToken: makeToken({ trip: "t-1", sub: "p-owner" }) },
      },
    });
    await screen.findByText("부산 해운대구 중동 1");
    fakeConnection.emit({ status: "synced" });
    fakeConnection.setUnsent(true);
    await userEvent.click(addButton());
    const first = fakeConnection.lastDoc();
    fakeConnection.emit({ status: "rejected" });
    await waitFor(() => expect(fakeConnection.lastDoc()).not.toBe(first));
    fakeConnection.setUnsent(false);
    // 기기 저장본을 아직 다 읽지 않았으면 옛 핀이 늦게 실릴 수 있다. 다시 누르지 못한다.
    fakeConnection.emit({ status: "synced", localLoaded: false });
    expect(screen.queryByText(/넣었어요/)).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "보내는 중이에요",
      }).disabled,
    ).toBe(true);
    fakeConnection.emit({ status: "synced", localLoaded: true });
    expect(screen.queryByText(/넣었어요/)).toBeNull();

    await userEvent.click(addButton());
    expect(screen.getByText(/넣었어요/)).toBeTruthy();
    expect(readPins(fakeConnection.lastDoc())).toHaveLength(1);
  });

  it("보기 권한 여행뿐이면 넣을 수 없다고 알린다", async () => {
    join("t-1", "VIEW");
    open({});
    await screen.findByText("넣을 수 있는 여행이 없어요");
    expect(screen.getByText(/편집 링크를 받아 주세요/)).toBeTruthy();
    expect(addButton().disabled).toBe(true);
    expect(fakeConnection.connectTrip).not.toHaveBeenCalled();
  });

  it("내가 만든 여행은 토큰이 없으면 받아서 넣는다", async () => {
    document.cookie = "XSRF-TOKEN=x";
    const token = makeToken({ trip: "t-1", sub: "p-owner" });
    open({
      ...tripRoutes("t-1", "부산"),
      "GET /api/trips": {
        status: 200,
        body: [{ ...trip("t-1", "부산"), pinCount: 0, participants }],
      },
      "POST /api/trips/t-1/token": {
        status: 200,
        body: { participantToken: token },
      },
    });
    await screen.findByText("부산 해운대구 중동 1");
    expect(fakeConnection.connectTrip).toHaveBeenCalledWith(
      expect.objectContaining({ tripId: "t-1", token }),
    );
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(token);
  });

  it("서버가 토큰을 거절하면 지우고 다시 들어가라고 알린다", async () => {
    join("t-1");
    open(tripRoutes("t-1", "부산"));
    await screen.findByText("부산 해운대구 중동 1");
    fakeConnection.emit({ status: "rejected" });
    await waitFor(() =>
      expect(screen.getByText(/다시 들어가야 해요/)).toBeTruthy(),
    );
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
    expect(addButton().disabled).toBe(true);
  });

  it("공유받은 글은 글로만 그린다", async () => {
    join("t-1");
    open(tripRoutes("t-1", "부산"), {
      title: "<img src=x onerror=alert(1)>",
      text: `${URL} 봐 줘`,
    });
    await screen.findByText("부산 해운대구 중동 1");
    expect(document.querySelector('img[src="x"]')).toBeNull();
    // 받은 링크는 누를 수 없다.
    expect(screen.getByText(URL).closest("a")).toBeNull();
  });

  it("받은 것이 없으면 공유하는 방법을 알린다", () => {
    open({}, {});
    expect(
      screen.getByRole("heading", { name: "공유받은 링크가 없어요" }),
    ).toBeTruthy();
  });
});

describe("공유받은 사진으로 후보 넣기", () => {
  const ID = "0f8e4c1a-3b2d-4c5e-9f6a-7b8c9d0e1f2a";
  const ADDRESS = `GET /api/places/address?${new URLSearchParams({
    lat: String(SEOUL_POSITION.lat),
    lng: String(SEOUL_POSITION.lng),
  })}`;

  /** 서비스 워커가 사진을 받아 둔 것처럼 채운 Cache Storage */
  function stubInbox(
    entries: Record<string, Uint8Array<ArrayBuffer> | object>,
  ) {
    const store = new Map(Object.entries(entries));
    const deleted: string[] = [];
    vi.stubGlobal("caches", {
      has: () => Promise.resolve(true),
      open: () =>
        Promise.resolve({
          match: (key: string) => {
            const body = store.get(key);
            return Promise.resolve(
              body === undefined
                ? undefined
                : body instanceof Uint8Array
                  ? new Response(body)
                  : Response.json(body),
            );
          },
          delete: (key: string) => {
            deleted.push(key);
            return Promise.resolve(store.delete(key));
          },
        }),
    });
    return deleted;
  }

  function openPhotos(id: string, routes: Record<string, FakeReply>) {
    const api = fakeFetch({
      "GET /api/trips": problem(401, "UNAUTHORIZED"),
      ...routes,
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp(`/share?photos=${id}`);
    return api;
  }

  it("찍은 곳을 찾아 고른 여행에 직접 핀으로 넣고, 받아 둔 사진은 지운다", async () => {
    join("t-1");
    const deleted = stubInbox({
      [`/share-inbox/${ID}/meta`]: { count: 2, total: 2 },
      [`/share-inbox/${ID}/0`]: seoulJpeg(),
      [`/share-inbox/${ID}/1`]: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    });
    openPhotos(ID, {
      ...tripRoutes("t-1", "서울 나들이"),
      [ADDRESS]: {
        status: 200,
        body: { address: "서울 중구 태평로1가 31", roadAddress: null },
      },
    });

    expect(
      await screen.findByText(
        "사진 2장에서 1곳을 찾았어요. 고른 곳만 후보로 넣어요.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("공유받은 사진 2장이에요")).toBeTruthy();
    expect(
      screen.getByText("위치를 읽을 수 없는 파일 1장은 넣지 않았어요."),
    ).toBeTruthy();
    expect(await screen.findByText("서울 중구 태평로1가 31")).toBeTruthy();
    // 지도가 없는 화면이라 지도 단추가 없다.
    expect(screen.queryByRole("button", { name: /지도에서 보기/ })).toBeNull();
    expect(deleted).toEqual([
      `/share-inbox/${ID}/meta`,
      `/share-inbox/${ID}/0`,
      `/share-inbox/${ID}/1`,
    ]);

    const add = () =>
      screen.getByRole<HTMLButtonElement>("button", {
        name: /곳을 후보로 넣기|후보로 넣기|보내는 중이에요/,
      });
    expect(add().disabled).toBe(true);
    fakeConnection.emit({ status: "synced", localLoaded: true });
    expect(add().textContent).toBe("1곳을 후보로 넣기");

    await userEvent.clear(
      screen.getByRole("textbox", { name: "1번째 곳 이름" }),
    );
    await userEvent.type(
      screen.getByRole("textbox", { name: "1번째 곳 이름" }),
      "시청 앞",
    );
    expect(readPins(fakeConnection.lastDoc())).toEqual([]);
    fakeConnection.setUnsent(true);
    await userEvent.click(add());
    expect(readPins(fakeConnection.lastDoc())).toMatchObject([
      {
        kind: "dropped",
        name: "시청 앞",
        category: "other",
        position: SEOUL_POSITION,
        createdBy: "p-minji",
      },
    ]);
    expect(add().textContent).toBe("보내는 중이에요");
    expect(
      screen
        .getByRole("textbox", { name: "1번째 곳 이름" })
        .matches(":disabled"),
    ).toBe(true);

    fakeConnection.setUnsent(false);
    expect(
      await screen.findByText("1곳을 서울 나들이의 후보로 넣었어요."),
    ).toBeTruthy();
    expect(screen.getByText("넣었어요.")).toBeTruthy();
    // 다시 연결해 보내지 않은 변경이 잠깐 생겨도 되돌리지 않는다.
    fakeConnection.setUnsent(true);
    expect(
      screen.getByText("1곳을 서울 나들이의 후보로 넣었어요."),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "여행으로 가기" }));
    expect(screen.getByTestId("location").textContent).toBe("/trips/t-1");
  });

  it("보내는 사이 남이 지운 곳은 다시 넣지 않고 지금은 없다고 보여 준다", async () => {
    join("t-1");
    const id = "2b3c4d5e-6f7a-4b2c-9d0e-1f2a3b4c5d6e";
    stubInbox({
      [`/share-inbox/${id}/meta`]: { count: 1, total: 1 },
      [`/share-inbox/${id}/0`]: seoulJpeg(),
    });
    openPhotos(id, {
      ...tripRoutes("t-1", "서울 나들이"),
      [ADDRESS]: {
        status: 200,
        body: { address: "서울 중구 태평로1가 31", roadAddress: null },
      },
    });
    await screen.findByText(/1곳을 찾았어요/);
    fakeConnection.emit({ status: "synced", localLoaded: true });
    fakeConnection.setUnsent(true);
    await userEvent.click(
      screen.getByRole("button", { name: "1곳을 후보로 넣기" }),
    );
    const doc = fakeConnection.lastDoc();
    const [pin] = readPins(doc);
    act(() => {
      deletePin(doc, pin?.id ?? "", {
        participantId: "p-owner",
        origin: Symbol("남"),
      });
    });
    fakeConnection.setUnsent(false);

    expect(
      await screen.findByText("되돌렸거나 지워져서 지금은 없어요."),
    ).toBeTruthy();
    expect(screen.queryByText(/후보로 넣었어요/)).toBeNull();
    expect(screen.queryByRole("button", { name: /후보로 넣기/ })).toBeNull();
    expect(screen.getByRole("link", { name: "여행으로 가기" })).toBeTruthy();
    expect(readPins(doc)).toEqual([]);
  });

  it("삼성 HEIC는 서비스 워커가 받아 둔 끝의 조각으로 찍은 곳을 찾는다", async () => {
    join("t-1");
    const id = "3c4d5e6f-7a8b-4c3d-8e0f-2a3b4c5d6e7f";
    // 큰 mdat 뒤의 meta에 Exif 자리가 있다. 앞 256KB만으로는 읽지 못한다.
    const heic = heifWithExif(seoulTiff(), {
      layout: "mdat-first",
      imageBytes: PHOTO_HEAD_BYTES * 3,
    });
    const ranges = await keptRanges(new Blob([heic]));
    const body = new Uint8Array(
      ranges.flatMap(([start, end]) => [...heic.subarray(start, end)]),
    );
    stubInbox({
      [`/share-inbox/${id}/meta`]: {
        count: 1,
        total: 1,
        photos: [{ size: heic.length, ranges }],
      },
      [`/share-inbox/${id}/0`]: body,
    });
    openPhotos(id, {
      ...tripRoutes("t-1", "서울 나들이"),
      [ADDRESS]: {
        status: 200,
        body: { address: "서울 중구 태평로1가 31", roadAddress: null },
      },
    });

    expect(
      await screen.findByText(
        "사진 1장에서 1곳을 찾았어요. 고른 곳만 후보로 넣어요.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/위치를 읽지 못했어요/)).toBeNull();
    expect(await screen.findByText("서울 중구 태평로1가 31")).toBeTruthy();
  });

  it("위치를 읽지 못한 HEIC는 바꿔 고르라고 하지 않고 여행 화면에서 넣으라고 한다 (결정 0091)", async () => {
    join("t-1");
    const id = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
    // 옛 서비스 워커가 앞 256KB만 받아 두었다. 삼성 HEIC의 Exif 자리는 그 밖이다.
    const heic = heifWithExif(seoulTiff(), {
      layout: "mdat-first",
      imageBytes: PHOTO_HEAD_BYTES * 3,
    });
    stubInbox({
      [`/share-inbox/${id}/meta`]: {
        count: 1,
        total: 1,
        photos: [{ size: heic.length, ranges: [[0, PHOTO_HEAD_BYTES]] }],
      },
      [`/share-inbox/${id}/0`]: heic.slice(0, PHOTO_HEAD_BYTES),
    });
    openPhotos(id, tripRoutes("t-1", "서울 나들이"));

    expect(
      await screen.findByText(
        "HEIC 사진 1장은 위치를 읽지 못했어요. 그 장소는 여행 화면에서 검색해 넣어 주세요.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/JPEG로 바꿔 골라/)).toBeNull();
  });

  it("받아 둔 사진이 없으면 다시 공유하라고 한다", async () => {
    join("t-1");
    stubInbox({});
    // 화면은 id마다 한 번만 꺼낸다. 앞 시험과 다른 id를 쓴다.
    openPhotos(
      "1a2b3c4d-5e6f-4a1b-8c9d-0e1f2a3b4c5d",
      tripRoutes("t-1", "서울 나들이"),
    );
    expect(
      await screen.findByText(/공유받은 사진을 찾지 못했어요/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "내 여행으로 가기" })).toBeTruthy();
    expect(fakeConnection.connectTrip).not.toHaveBeenCalled();
  });

  it("서비스 워커 없이 받은 공유는 앱을 연 뒤 다시 공유하라고 한다", () => {
    vi.stubGlobal("fetch", fakeFetch({}).fetch);
    renderApp("/share?failed=1");
    expect(screen.getByText("공유받은 것을 읽지 못했어요")).toBeTruthy();
    expect(
      screen.getByText("트립캔버스를 한 번 연 뒤 다시 공유해 주세요."),
    ).toBeTruthy();
  });
});
