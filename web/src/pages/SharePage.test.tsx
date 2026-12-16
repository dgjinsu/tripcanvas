// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PastedCandidate } from "../api/endpoints";
import { createKakaoPin, readPins } from "../collab/pins";
import { page, place, searchRoute } from "../places/testPlaces";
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
    fakeConnection.emit({ status: "synced" });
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
