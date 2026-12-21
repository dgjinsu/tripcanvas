// @vitest-environment jsdom
import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import { readPins } from "../collab/pins";
import { loadKakaoMap } from "../map/kakaoMapView";
import { announceTripRevision } from "../presence/awareness";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { fakeConnection } from "../test/fakeConnection";
import type { fakeMapLoader } from "../test/fakeMapView";
import { fakeFetch, makeToken, problem, type FakeReply } from "../test/helpers";
import { renderApp } from "../test/renderApp";

vi.mock("../realtime/tripConnection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectTrip: (await import("../test/fakeConnection")).fakeConnection
    .connectTrip,
}));

// jsdom에는 카카오 SDK와 WebGL이 없다. 지도는 가짜로 바꿔 끼운다.
vi.mock("../map/kakaoMapView", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadKakaoMap: (await import("../test/fakeMapView")).fakeMapLoader(),
}));
vi.mock("../map/loadWorldMap", async () => ({
  loadWorldMap: (await import("../test/fakeMapView")).fakeMapLoader(),
}));

const trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};
const participants = [
  { id: "p-owner", nickname: "진수", color: "#2563EB", owner: true },
  { id: "p-minji", nickname: "민지", color: "#DB2777", owner: false },
];

function tripRoutes(
  extra: Record<string, FakeReply> = {},
): Record<string, FakeReply> {
  return {
    "GET /api/trips/t-1": { status: 200, body: trip },
    "GET /api/trips/t-1/participants": { status: 200, body: participants },
    "GET /api/trips/t-1/invites": problem(401, "UNAUTHORIZED"),
    ...extra,
  };
}

function setup(routes: Record<string, FakeReply>, path = "/trips/t-1") {
  const api = fakeFetch(routes);
  vi.stubGlobal("fetch", api.fetch);
  renderApp(path);
  return api;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  fakeConnection.reset();
});

describe("여행 화면", () => {
  it("저장된 토큰으로 여행 정보, Day 탭, 참여자, 연결 상태를 보여 준다", async () => {
    const token = makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" });
    localStorage.setItem("tripcanvas.token.t-1", token);
    const api = setup(tripRoutes());

    expect(
      await screen.findByRole("heading", { name: "부산 2박 3일" }),
    ).toBeTruthy();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["전체", "Day 1", "Day 2", "Day 3", "후보 0"]);
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe(
      "전체",
    );
    await userEvent.click(screen.getByRole("tab", { name: "Day 1" }));
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "Day 1 · 3월 14일(토)",
    );
    await userEvent.click(screen.getByRole("tab", { name: "Day 3" }));
    expect(screen.getByRole("tabpanel").textContent).toContain(
      "Day 3 · 3월 16일(월)",
    );

    await userEvent.click(screen.getByRole("button", { name: "참여자" }));
    const people = screen.getByRole("dialog", { name: "참여자" });
    expect(within(people).getByText("참여자 2명")).toBeTruthy();
    const row = (name: string) =>
      within(people).getByText(name).closest("li")?.textContent;
    expect(row("민지")).toContain("(나)");
    expect(row("진수")).toContain("만든 사람");
    expect(row("민지")).not.toContain("만든 사람");
    // 손님에게는 초대 링크도 내보내기도 없다.
    expect(
      within(people).queryByRole("button", { name: /내보내기/ }),
    ).toBeNull();
    await userEvent.click(within(people).getByRole("button", { name: "닫기" }));

    expect(fakeConnection.connectTrip).toHaveBeenCalledWith({
      tripId: "t-1",
      token,
      url: "ws://localhost:3000/realtime",
      persistLocally: true,
      prepare: expect.any(Function) as unknown,
    });
    expect(screen.getByText("연결하는 중이에요")).toBeTruthy();
    fakeConnection.emit({ status: "synced" });
    expect(screen.getByText("실시간으로 연결됐어요")).toBeTruthy();
    fakeConnection.emit({ status: "disconnected", localLoaded: true });
    // 끊기면 카드의 딱지 대신 지도 위 알림 띠로 알린다(W50).
    expect(screen.queryByText("실시간으로 연결됐어요")).toBeNull();
    expect(
      screen.getByText("연결이 끊겼어요 · 다시 연결하는 중이에요"),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "쓰던 내용은 이 기기에 남아 있어요. 다시 연결되면 합쳐져요.",
      ),
    ).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "지금 연결" }));
    expect(fakeConnection.reconnect).toHaveBeenCalledTimes(1);
    fakeConnection.emit({ status: "synced" });
    expect(screen.queryByRole("button", { name: "지금 연결" })).toBeNull();

    const tripCall = api.calls.find((c) => c.url === "/api/trips/t-1");
    expect(tripCall?.headers.Authorization).toBe(`Bearer ${token}`);
    expect(screen.queryByText("초대 링크")).toBeNull();
  });

  it("빈 여행 안내는 서버와 맞춘 뒤에만 띄운다 (W11)", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    setup(tripRoutes());
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    // 이 기기 저장본은 비어 있어도 다 읽었다고 알린다. 남의 핀이 아직 안 왔을 수 있다.
    fakeConnection.emit({ status: "connecting", localLoaded: true });
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();
    fakeConnection.emit({ status: "disconnected" });
    expect(screen.queryByRole("region", { name: "시작 안내" })).toBeNull();

    fakeConnection.emit({ status: "synced" });
    expect(screen.getByRole("region", { name: "시작 안내" })).toBeTruthy();
    // 한 번 맞춘 뒤에는 끊겨도 그대로 둔다.
    fakeConnection.emit({ status: "disconnected" });
    expect(screen.getByRole("region", { name: "시작 안내" })).toBeTruthy();
  });

  it("보기 권한이면 보기 전용이라고 보여 준다 (W51)", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", role: "VIEW" }),
    );
    setup(tripRoutes());
    expect(await screen.findByText("보기 전용으로 보고 있어요")).toBeTruthy();
    expect(fakeConnection.connectTrip).toHaveBeenCalledWith(
      expect.objectContaining({ persistLocally: false }),
    );
    const toolbar = screen.getByRole("toolbar", { name: "보기" });
    expect(within(toolbar).getByRole("button", { name: "숙소" })).toBeTruthy();
    await userEvent.click(
      within(toolbar).getByRole("button", { name: "후보 보기" }),
    );
    expect(
      screen.getByRole("tab", { name: "후보 0" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.queryByRole("toolbar", { name: "편집" })).toBeNull();
    // 보기 권한은 기기에 저장하지 않는다. 끊겨도 남아 있다고 말하지 않는다.
    fakeConnection.emit({ status: "disconnected" });
    expect(
      screen.getByText(
        "보기 전용이라 이 기기에 저장하지 않아요. 다시 연결되면 최신 내용을 보여 줘요.",
      ),
    ).toBeTruthy();
  });

  it("서버가 문서를 잠깐 못 열면 토큰을 지우지 않고 다시 시도한다고 알린다", async () => {
    const token = makeToken({ trip: "t-1" });
    localStorage.setItem("tripcanvas.token.t-1", token);
    const api = setup(tripRoutes());
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    fakeConnection.emit({ status: "unavailable", localLoaded: true });
    expect(
      screen.getByText(
        "서버가 여행 문서를 열지 못했어요 · 다시 시도하는 중이에요",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "쓰던 내용은 이 기기에 남아 있어요. 다시 연결되면 합쳐져요.",
      ),
    ).toBeTruthy();
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(token);
    expect(api.calls.some((c) => c.url === "/api/me")).toBe(false);
  });

  it("만든 사람에게는 편집용·보기용 링크 복사 버튼을 준다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    setup(
      tripRoutes({
        "GET /api/trips/t-1/invites": {
          status: 200,
          body: { edit: "e-code", view: "v-code" },
        },
      }),
    );
    await userEvent.click(await screen.findByRole("button", { name: "초대" }));
    expect(screen.getByRole("textbox", { name: "편집용 링크" })).toHaveProperty(
      "value",
      "http://localhost:3000/join/e-code",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "보기용 링크 복사" }),
    );
    expect(writeText).toHaveBeenCalledWith("http://localhost:3000/join/v-code");
    expect(
      (await screen.findByText("복사했어요")).closest("button")?.ariaLabel,
    ).toBe("보기용 링크 복사");
  });

  it("토큰이 없고 만든 사람이면 세션으로 받아 저장한다", async () => {
    const fresh = makeToken({ trip: "t-1", sub: "p-owner" });
    const api = setup(
      tripRoutes({
        "GET /api/me": { status: 200, body: { nickname: "진수" } },
        "POST /api/trips/t-1/token": {
          status: 200,
          body: { participantToken: fresh },
        },
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "부산 2박 3일" }),
    ).toBeTruthy();
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(fresh);
    expect(api.calls.some((c) => c.url === "/api/trips/t-1/token")).toBe(true);
  });

  it("토큰이 만료된 손님은 그 초대 링크의 이름 고르기로 보낸다", async () => {
    const expired = Math.floor(Date.now() / 1000) - 10;
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", exp: expired }),
    );
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    setup({
      "GET /api/me": problem(401, "UNAUTHORIZED"),
      "GET /api/invites/code-a": {
        status: 200,
        body: { trip, role: "EDIT", participants, pinCount: 0 },
      },
    });
    expect(
      await screen.findByText(
        "이 기기의 입장 정보가 끝났어요. 내 이름을 골라 다시 들어와 주세요.",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/join/code-a");
    expect(
      screen.getByRole("button", { name: "전에 들어왔어요" }),
    ).toHaveProperty("ariaPressed", "true");
  });

  it("내보낸 손님에게는 남의 이름을 고르게 하지 않고 새 이름으로 들어오라고 알린다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "removed" }),
    );
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    setup(
      tripRoutes({
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/invites/code-a": {
          status: 200,
          body: { trip, role: "EDIT", participants, pinCount: 0 },
        },
      }),
    );
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    fakeConnection.emit({ status: "rejected" });
    expect(
      await screen.findByText(
        "참여자에서 빠져서 더 볼 수 없어요. 다시 들어오려면 새 이름을 적어 주세요.",
      ),
    ).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/join/code-a");
    expect(screen.getByRole("button", { name: "처음 왔어요" })).toHaveProperty(
      "ariaPressed",
      "true",
    );
    expect(screen.queryByRole("radio", { name: "민지" })).toBeNull();
  });

  it("토큰이 거절돼도 참여자 목록에 있으면 내 이름을 고르게 한다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji" }),
    );
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    setup(
      tripRoutes({
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/invites/code-a": {
          status: 200,
          body: { trip, role: "EDIT", participants, pinCount: 0 },
        },
      }),
    );
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    fakeConnection.emit({ status: "rejected" });
    expect(
      await screen.findByText(/입장 정보가 끝났어요. 내 이름을 골라/),
    ).toBeTruthy();
  });

  it("로그인도 초대 코드도 없으면 어떻게 들어오는지 안내한다", async () => {
    setup({ "GET /api/me": problem(401, "UNAUTHORIZED") });
    expect(
      await screen.findByRole("heading", {
        name: "이 여행에 들어가려면 확인이 필요해요",
      }),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
  });

  it("실시간 서버가 토큰을 거절하면 지우고 한 번 다시 받는다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "old" }),
    );
    const fresh = makeToken({ trip: "t-1", sub: "new" });
    setup(
      tripRoutes({
        "GET /api/me": { status: 200, body: { nickname: "진수" } },
        "POST /api/trips/t-1/token": {
          status: 200,
          body: { participantToken: fresh },
        },
      }),
    );
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    fakeConnection.emit({ status: "rejected" });
    await vi.waitFor(() =>
      expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(fresh),
    );
    await vi.waitFor(() =>
      expect(fakeConnection.connectTrip).toHaveBeenLastCalledWith(
        expect.objectContaining({ token: fresh }),
      ),
    );
  });

  it("API와 실시간 서버가 같은 토큰을 둘 다 거절해도 한 번만 다시 받는다", async () => {
    const old = makeToken({ trip: "t-1", sub: "old" });
    const fresh = makeToken({ trip: "t-1", sub: "new" });
    localStorage.setItem("tripcanvas.token.t-1", old);
    const api = setup(
      tripRoutes({
        "GET /api/me": { status: 200, body: { nickname: "진수" } },
        "POST /api/trips/t-1/token": {
          status: 200,
          body: { participantToken: fresh },
        },
        "GET /api/trips/t-1": (request) =>
          request.headers.Authorization === `Bearer ${old}`
            ? problem(401, "UNAUTHORIZED")
            : { status: 200, body: trip },
      }),
    );
    fakeConnection.emit({ status: "rejected" });

    expect(
      await screen.findByRole("heading", { name: "부산 2박 3일" }),
    ).toBeTruthy();
    expect(
      api.calls.filter((c) => c.url === "/api/trips/t-1/token"),
    ).toHaveLength(1);
    expect(screen.queryByText(/입장 정보가 맞지 않아요/)).toBeNull();
  });

  it("새로 받은 토큰까지 거절하면 되풀이하지 않고 안내한다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    // 서버는 받을 때마다 다른 토큰을 준다.
    let issued = 0;
    const api = setup(
      tripRoutes({
        "GET /api/me": { status: 200, body: { nickname: "진수" } },
        "POST /api/trips/t-1/token": () => ({
          status: 200,
          body: {
            participantToken: makeToken({
              trip: "t-1",
              sub: `new-${++issued}`,
            }),
          },
        }),
        "GET /api/trips/t-1": problem(401, "UNAUTHORIZED"),
      }),
    );
    expect(
      await screen.findByRole("heading", {
        name: "이 기기의 입장 정보가 맞지 않아요",
      }),
    ).toBeTruthy();
    expect(screen.getByText("참여자에서 빠졌을 수 있어요")).toBeTruthy();
    expect(
      api.calls.filter((c) => c.url === "/api/trips/t-1/token"),
    ).toHaveLength(1);

    // 직접 다시 시도하면 처음부터 다시 센다.
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(
      await screen.findByRole("heading", {
        name: "이 기기의 입장 정보가 맞지 않아요",
      }),
    ).toBeTruthy();
    expect(
      api.calls.filter((c) => c.url === "/api/trips/t-1/token").length,
    ).toBeGreaterThan(1);
  });

  it("내 여행이 아니고 초대 코드도 없으면 들어갈 수 없다고 안내한다", async () => {
    setup({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "POST /api/trips/t-1/token": problem(403, "FORBIDDEN"),
    });
    expect(
      await screen.findByRole("heading", {
        name: "이 여행에 들어갈 수 없어요",
      }),
    ).toBeTruthy();
    expect(screen.getByText("내가 만든 여행이 아니에요.")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "내 여행으로 가기" })
        .getAttribute("href"),
    ).toBe("/");
  });

  it("약관에 동의하지 않았으면 첫 화면의 동의 화면으로 보낸다 (결정 0093)", async () => {
    setup({
      "GET /api/me": {
        status: 200,
        body: { nickname: "진수", consent: null, consentRequired: true },
      },
      "POST /api/trips/t-1/token": problem(403, "CONSENT_REQUIRED"),
    });
    expect(
      await screen.findByRole("heading", { name: "반가워요, 처음 오셨네요" }),
    ).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/");
  });

  it("없는 여행이면 없는 페이지를 보여 준다 (W53)", async () => {
    setup({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "POST /api/trips/t-1/token": problem(404, "NOT_FOUND"),
    });
    expect(
      await screen.findByRole("heading", { name: "길을 잃은 것 같아요" }),
    ).toBeTruthy();
  });

  it("토큰은 맞지만 여행이 지워졌으면 없는 페이지를 보여 준다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    setup(tripRoutes({ "GET /api/trips/t-1": problem(404, "NOT_FOUND") }));
    expect(
      await screen.findByRole("heading", { name: "길을 잃은 것 같아요" }),
    ).toBeTruthy();
  });
});

describe("여행 정보 다시 받기 (결정 0033)", () => {
  const groups: Awareness[][] = [];
  afterEach(() => {
    for (const group of groups.splice(0)) {
      destroyAwareness(...group);
    }
  });

  it("다른 기기가 고쳤다고 알리거나 다시 맞추면 여행을 다시 받아 Day 탭을 바꾼다", async () => {
    const group = createAwarenessGroup(2);
    groups.push(group);
    const [mine, theirs] = group as [Awareness, Awareness];
    fakeConnection.setAwareness(mine);
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    let current = trip;
    const api = setup(
      tripRoutes({
        "GET /api/trips/t-1": () => ({ status: 200, body: current }),
      }),
    );
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    const tripGets = () =>
      api.calls.filter((c) => c.method === "GET" && c.url === "/api/trips/t-1")
        .length;
    const before = tripGets();

    current = { ...trip, endDate: "2026-03-15" };
    act(() => announceTripRevision(theirs, 1));
    await waitFor(() =>
      expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
        "전체",
        "Day 1",
        "Day 2",
        "후보 0",
      ]),
    );
    expect(tripGets()).toBe(before + 1);

    // 끊긴 사이 고친 기기가 나갔으면 알림이 없다. 다시 맞출 때 받는다(2초에 한 번으로 묶는다).
    current = trip;
    await act(() => new Promise((resolve) => setTimeout(resolve, 2100)));
    fakeConnection.emit({ status: "synced" });
    await waitFor(() =>
      expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
        "전체",
        "Day 1",
        "Day 2",
        "Day 3",
        "후보 0",
      ]),
    );
    expect(tripGets()).toBe(before + 2);
  }, 10_000);

  it("남이 나라를 바꿔 지도 화면을 새로 만들어도 되돌리기가 이어진다 (결정 0088)", async () => {
    const group = createAwarenessGroup(2);
    groups.push(group);
    const [mine, theirs] = group as [Awareness, Awareness];
    fakeConnection.setAwareness(mine);
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    let current: typeof trip & { country?: string } = trip;
    setup(
      tripRoutes({
        "GET /api/trips/t-1": () => ({ status: 200, body: current }),
      }),
    );
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    act(() => fakeConnection.emit({ status: "synced" }));
    const kakaoMap = (loadKakaoMap as ReturnType<typeof fakeMapLoader>).created;
    await waitFor(() => expect(kakaoMap()).not.toBeNull());
    act(() => kakaoMap()!.fireContextMenu({ lat: 35.2, lng: 129.1 }));
    const doc = fakeConnection.lastDoc();
    expect(readPins(doc)).toHaveLength(1);

    current = { ...trip, country: "JP" };
    act(() => announceTripRevision(theirs, 1));
    // 문서를 맞출 때 이미 한 번 받았다. 다시 받기는 2초에 한 번으로 묶는다.
    await screen.findByPlaceholderText(
      /예: 에펠탑, Dotonbori/,
      {},
      { timeout: 4000 },
    );

    const undo = screen.getByRole("button", { name: "되돌리기" });
    expect(undo).toHaveProperty("disabled", false);
    await userEvent.click(undo);
    expect(readPins(doc)).toEqual([]);
  }, 10_000);

  it("실시간 서버가 알리면 참여자 목록을 다시 받아 내보낸 사람을 뺀다 (결정 0036, 0091)", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    let members: ((typeof participants)[number] & { removed?: boolean })[] = [
      ...participants,
      { id: "p-junho", nickname: "준호", color: "#16A34A", owner: false },
    ];
    setup(
      tripRoutes({
        "GET /api/trips/t-1/participants": () => ({
          status: 200,
          body: members,
        }),
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "참여자" });
    expect(within(dialog).getByText("준호")).toBeTruthy();

    members = [
      ...participants,
      {
        id: "p-junho",
        nickname: "준호",
        color: "#16A34A",
        owner: false,
        removed: true,
      },
    ];
    fakeConnection.notify("participants");
    await waitFor(() => expect(within(dialog).queryByText("준호")).toBeNull());
  });
});

describe("인터넷 없이 열기 (결정 0077)", () => {
  const expired = Math.floor(Date.now() / 1000) - 10;

  it("받은 여행 정보를 이 기기에 두고, 서버에 닿지 못하면 저장본으로 연다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    setup(tripRoutes());
    await screen.findByRole("heading", { name: "부산 2박 3일" });
    await waitFor(() =>
      expect(localStorage.getItem("tripcanvas.saved.t-1")).toContain(
        "부산 2박 3일",
      ),
    );
    cleanup();
    fakeConnection.reset();

    // 끊긴 동안 토큰이 만료돼도 새 토큰을 받지 못하니 이 기기의 것으로 연다.
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT", exp: expired }),
    );
    const routes: Record<string, FakeReply> = {};
    setup(routes);
    expect(
      await screen.findByRole("heading", { name: "부산 2박 3일" }),
    ).toBeTruthy();
    fakeConnection.emit({ status: "connecting", localLoaded: true });
    expect(
      screen.getByText("인터넷이 없어 이 기기에 저장된 내용을 보여 줘요"),
    ).toBeTruthy();
    expect(
      screen.getByText("고친 것은 이 기기에 남고, 인터넷이 돌아오면 합쳐져요."),
    ).toBeTruthy();
    // 띠와 딱지를 함께 보이지 않는다.
    expect(screen.queryByText("연결하는 중이에요")).toBeNull();
    // 장소 검색, 붙여넣기, 설정은 API 서버가 있어야 해서 감춘다.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "붙여넣기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "설정" })).toBeNull();

    // 인터넷이 돌아오면 다시 받아 여느 화면으로 돌아간다.
    Object.assign(routes, tripRoutes());
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() =>
      expect(
        screen.queryByText("인터넷이 없어 이 기기에 저장된 내용을 보여 줘요"),
      ).toBeNull(),
    );
    expect(screen.getByRole("button", { name: "붙여넣기" })).toBeTruthy();
  });

  it("저장본이 없으면 여느 때처럼 서버에 닿지 못했다고 알린다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    setup({});
    expect(
      await screen.findByRole("button", { name: "다시 시도" }),
    ).toBeTruthy();
  });

  it("지워진 여행이면 저장본도 지운다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    localStorage.setItem("tripcanvas.saved.t-1", "{}");
    setup(
      tripRoutes({
        "GET /api/trips/t-1": problem(404, "TRIP_NOT_FOUND"),
      }),
    );
    await waitFor(() =>
      expect(localStorage.getItem("tripcanvas.saved.t-1")).toBeNull(),
    );
  });
});

describe("복사해서 만든 여행 (결정 0079)", () => {
  it("둔 복사본을 문서를 열 때 넣고, 서버가 받은 뒤에 지운다", async () => {
    const Y = await import("yjs");
    const { createKakaoPin, readPins } = await import("../collab/pins");
    const { buildTripCopy } = await import("../collab/tripCopy");
    const { savePendingCopy } = await import("../tripCopy/pendingCopy");
    const source = new Y.Doc();
    createKakaoPin(
      source,
      { placeId: "77", query: "부산타워" },
      { participantId: "p-old", origin: "test" },
    );
    savePendingCopy(
      localStorage,
      "t-1",
      buildTripCopy(source, {
        sourceDays: 3,
        dayCount: 3,
        participantId: "p-minji",
      }),
    );
    const token = makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" });
    localStorage.setItem("tripcanvas.token.t-1", token);
    setup(tripRoutes());
    await screen.findByRole("heading", { name: "부산 2박 3일" });

    expect(readPins(fakeConnection.lastDoc())).toHaveLength(1);
    // 기기 저장본만으로는 지우지 않는다. 처음 저장이 실패해도 다 읽었다고 알릴 수 있다.
    fakeConnection.emit({ localLoaded: true });
    expect(localStorage.getItem("tripcanvas.copy.t-1")).not.toBeNull();
    // 맞췄어도 아직 보내지 않은 변경이 있으면 남긴다.
    fakeConnection.setUnsent(true);
    fakeConnection.emit({ status: "synced" });
    expect(localStorage.getItem("tripcanvas.copy.t-1")).not.toBeNull();
    fakeConnection.setUnsent(false);
    expect(localStorage.getItem("tripcanvas.copy.t-1")).toBeNull();
  });
});

describe("여행에서 나가기 (결정 0085)", () => {
  const groups: Awareness[][] = [];
  afterEach(() => {
    for (const group of groups.splice(0)) {
      destroyAwareness(...group);
    }
  });

  it("나가면 이 기기의 여행을 모두 지운 뒤 첫 화면으로 간다", async () => {
    const token = makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" });
    localStorage.setItem("tripcanvas.token.t-1", token);
    const keys = [
      "tripcanvas.invite.t-1",
      "tripcanvas.saved.t-1",
      "tripcanvas.visited.t-1",
      "tripcanvas.commentsSeen.t-1",
      "tripcanvas.newsSeen.t-1",
      "tripcanvas.copy.t-1",
    ];
    // 다른 여행의 값은 남는다.
    localStorage.setItem("tripcanvas.visited.t-2", "[]");
    const api = setup(
      tripRoutes({
        "POST /api/trips/t-1/leave": { status: 204 },
        "GET /api/me": problem(401, "UNAUTHORIZED"),
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    fakeConnection.emit({ status: "synced" });
    // 화면이 뜬 뒤에 둔다. 여행 정보 저장본은 받을 때마다 다시 쓴다.
    for (const key of keys) {
      localStorage.setItem(key, "x");
    }

    await userEvent.click(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe("/"),
    );
    const leave = api.calls.find((call) => call.url.endsWith("/leave"));
    expect(leave?.method).toBe("POST");
    expect(leave?.headers.Authorization).toBe(`Bearer ${token}`);
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
    for (const key of keys) {
      expect(localStorage.getItem(key), key).toBeNull();
    }
    expect(localStorage.getItem("tripcanvas.visited.t-2")).toBe("[]");
  });

  it("서버가 연결을 먼저 닫고 응답을 잃어도 입장 화면이 아니라 첫 화면으로 가고 이 기기의 여행을 지운다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    setup(
      tripRoutes({
        // 서버는 나가기를 받았다. 연결 닫기가 먼저 오고 응답은 닿지 못한다.
        "POST /api/trips/t-1/leave": () => {
          fakeConnection.emit({ status: "rejected" });
          return { status: 502 };
        },
        "GET /api/me": problem(401, "UNAUTHORIZED"),
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    fakeConnection.emit({ status: "synced" });
    localStorage.setItem("tripcanvas.visited.t-1", "[]");
    await userEvent.click(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe("/"),
    );
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
    expect(localStorage.getItem("tripcanvas.visited.t-1")).toBeNull();
  });

  it("나가기가 401이면 나간 것으로 보지 않고 저장본을 남긴 채 토큰을 다시 찾는다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    setup(
      tripRoutes({
        "POST /api/trips/t-1/leave": problem(401, "UNAUTHORIZED"),
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/invites/code-a": {
          status: 200,
          body: { trip, role: "EDIT", participants, pinCount: 0 },
        },
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    fakeConnection.emit({ status: "synced" });
    localStorage.setItem("tripcanvas.visited.t-1", "[]");
    await userEvent.click(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe("/join/code-a"),
    );
    expect(localStorage.getItem("tripcanvas.visited.t-1")).toBe("[]");
  });

  it("나가기 응답을 잃고 한참 뒤에 온 거절은 여느 거절로 다룬다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    setup(
      tripRoutes({
        "POST /api/trips/t-1/leave": { status: 502 },
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/invites/code-a": {
          status: 200,
          body: { trip, role: "EDIT", participants, pinCount: 0 },
        },
      }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    fakeConnection.emit({ status: "synced" });
    localStorage.setItem("tripcanvas.visited.t-1", "[]");
    await userEvent.click(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "나가기" }));
    expect(
      await screen.findByText(
        "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeTruthy();

    const later = Date.now() + 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    try {
      fakeConnection.emit({ status: "rejected" });
      await waitFor(() =>
        expect(screen.getByTestId("location").textContent).toBe("/join/code-a"),
      );
    } finally {
      vi.restoreAllMocks();
    }
    expect(localStorage.getItem("tripcanvas.visited.t-1")).toBe("[]");
  });

  it("서버에 보내지 못한 변경이 있으면 나가지 않는다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-minji", role: "EDIT" }),
    );
    const api = setup(tripRoutes());
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    fakeConnection.emit({ status: "synced" });
    fakeConnection.setUnsent(true);
    await userEvent.click(
      screen.getByRole("button", { name: "여행에서 나가기" }),
    );
    const leave = screen.getByRole("button", { name: "나가기" });
    expect((leave as HTMLButtonElement).disabled).toBe(true);
    fakeConnection.setUnsent(false);
    expect((leave as HTMLButtonElement).disabled).toBe(false);
    fakeConnection.emit({ status: "disconnected" });
    expect((leave as HTMLButtonElement).disabled).toBe(true);
    expect(api.calls.some((call) => call.url.endsWith("/leave"))).toBe(false);
  });

  it("남의 기기가 접속 상태에서 빠지기만 하면 참여자 목록을 다시 받지 않고, 서버가 알리면 받는다 (결정 0091)", async () => {
    const group = createAwarenessGroup(2);
    groups.push(group);
    const [mine, theirs] = group as [Awareness, Awareness];
    fakeConnection.setAwareness(mine);
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner", role: "EDIT" }),
    );
    let members: ((typeof participants)[number] & { removed?: boolean })[] =
      participants;
    const api = setup(
      tripRoutes({
        "GET /api/trips/t-1/participants": () => ({
          status: 200,
          body: members,
        }),
      }),
    );
    const participantGets = () =>
      api.calls.filter(
        (c) => c.method === "GET" && c.url === "/api/trips/t-1/participants",
      ).length;
    act(() => theirs.setLocalStateField("participant", participants[1]));
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "참여자" });
    expect(within(dialog).getByText("민지")).toBeTruthy();
    const before = participantGets();

    // 민지가 탭을 닫았다. 접속 상태만 빠지고 목록은 그대로다.
    act(() => theirs.setLocalState(null));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(participantGets()).toBe(before);
    expect(within(dialog).getByText("민지")).toBeTruthy();

    // 민지가 나갔다. 서버가 민지의 연결을 닫고 남은 기기에 알린다.
    members = [participants[0]!, { ...participants[1]!, removed: true }];
    fakeConnection.notify("participants");
    await waitFor(() => expect(within(dialog).queryByText("민지")).toBeNull());
    expect(participantGets()).toBe(before + 1);
  });

  it("알림으로 참여자 목록을 받지 못하면 화면이나 인터넷이 돌아올 때 다시 받는다 (결정 0091)", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner", role: "EDIT" }),
    );
    let members: ((typeof participants)[number] & { removed?: boolean })[] =
      participants;
    let failing = false;
    const api = setup(
      tripRoutes({
        "GET /api/trips/t-1/participants": () =>
          failing
            ? problem(502, "BAD_GATEWAY")
            : { status: 200, body: members },
      }),
    );
    const participantGets = () =>
      api.calls.filter(
        (c) => c.method === "GET" && c.url === "/api/trips/t-1/participants",
      ).length;
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "참여자" });
    expect(within(dialog).getByText("민지")).toBeTruthy();

    // 민지가 나갔는데 알림으로 다시 받기가 실패했다. 지금 목록을 그대로 쓴다.
    members = [participants[0]!, { ...participants[1]!, removed: true }];
    failing = true;
    const before = participantGets();
    fakeConnection.notify("participants");
    await waitFor(() => expect(participantGets()).toBe(before + 1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(within(dialog).getByText("민지")).toBeTruthy();

    // 화면으로 돌아와도 실패하면 낡은 채로 남는다.
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(participantGets()).toBe(before + 2));
    expect(within(dialog).getByText("민지")).toBeTruthy();

    // 인터넷이 돌아오면 다시 받는다. 이번에는 받는다.
    failing = false;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    await waitFor(() => expect(within(dialog).queryByText("민지")).toBeNull());
    expect(participantGets()).toBe(before + 3);

    // 받은 뒤에는 화면으로 돌아와도 참여자 목록은 다시 받지 않는다.
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(participantGets()).toBe(before + 3);
  });

  it("끊겼다 다시 맞추면 참여자 목록도 다시 받는다. 끊긴 사이 온 알림은 받지 못했다 (결정 0085, 0091)", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner", role: "EDIT" }),
    );
    let members: ((typeof participants)[number] & { removed?: boolean })[] =
      participants;
    setup(
      tripRoutes({
        "GET /api/trips/t-1/participants": () => ({
          status: 200,
          body: members,
        }),
      }),
    );
    fakeConnection.emit({ status: "synced" });
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "참여자" });
    expect(within(dialog).getByText("민지")).toBeTruthy();

    // 끊긴 사이 민지가 나갔다. 알림은 오지 않는다.
    fakeConnection.emit({ status: "disconnected" });
    members = [participants[0]!, { ...participants[1]!, removed: true }];
    fakeConnection.emit({ status: "synced" });
    await waitFor(() => expect(within(dialog).queryByText("민지")).toBeNull());
  });

  it("첫 로드가 끝나기 전에 알림으로 받은 참여자 목록이 첫 로드의 목록을 이긴다 (결정 0091)", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner", role: "EDIT" }),
    );
    let members: ((typeof participants)[number] & { removed?: boolean })[] =
      participants;
    let answerTrip: () => void = () => undefined;
    const tripAnswered = new Promise<void>((resolve) => {
      answerTrip = resolve;
    });
    const api = setup(
      tripRoutes({
        // 여행 정보가 늦어 첫 로드가 끝나지 않는다. 첫 로드의 참여자 목록은 민지가 있을 때 받았다.
        "GET /api/trips/t-1": () =>
          tripAnswered.then(() => ({ status: 200, body: trip })),
        "GET /api/trips/t-1/participants": () => ({
          status: 200,
          body: members,
        }),
      }),
    );
    const participantGets = () =>
      api.calls.filter(
        (c) => c.method === "GET" && c.url === "/api/trips/t-1/participants",
      ).length;
    await waitFor(() => expect(participantGets()).toBeGreaterThan(0));
    const before = participantGets();

    // 그사이 민지가 나갔다. 서버가 알려 다시 받는다.
    members = [participants[0]!, { ...participants[1]!, removed: true }];
    fakeConnection.notify("participants");
    await waitFor(() => expect(participantGets()).toBe(before + 1));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    // 첫 로드가 끝난다. 먼저 받은 목록으로 되돌아가지 않는다.
    answerTrip();
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "참여자" });
    expect(within(dialog).getByText("진수")).toBeTruthy();
    expect(within(dialog).queryByText("민지")).toBeNull();
  });

  it("만든 사람에게는 나가기가 없다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner", role: "EDIT" }),
    );
    setup(tripRoutes());
    await userEvent.click(
      await screen.findByRole("button", { name: "참여자" }),
    );
    await screen.findByRole("dialog", { name: "참여자" });
    expect(
      screen.queryByRole("button", { name: "여행에서 나가기" }),
    ).toBeNull();
  });
});
