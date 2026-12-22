// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeConnection } from "./test/fakeConnection";
import { fakeFetch, makeToken, problem } from "./test/helpers";
import { renderApp } from "./test/renderApp";

vi.mock("./realtime/tripConnection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectTrip: (await import("./test/fakeConnection")).fakeConnection
    .connectTrip,
}));

const trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};

const owner = {
  id: "p-owner",
  nickname: "진수",
  color: "#2563EB",
  owner: true,
};
const minji = {
  id: "p-minji",
  nickname: "민지",
  color: "#DB2777",
  owner: false,
};
/** 나간 사람. 카드에 그리지 않는다(결정 0091) */
const gone = {
  id: "p-gone",
  nickname: "나간이",
  color: "#5B6370",
  owner: false,
  removed: true,
};

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=csrf-1";
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  fakeConnection.reset();
});

describe("없는 페이지 (W53)", () => {
  it("모르는 주소면 없는 페이지와 내 여행으로 가는 링크를 보여 준다", async () => {
    vi.stubGlobal("fetch", fakeFetch({}).fetch);
    renderApp("/no/such/page");
    expect(
      screen.getByRole("heading", { name: "길을 잃은 것 같아요" }),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole("link", { name: "내 여행으로 가기" }),
    );
    expect(screen.getByTestId("location").textContent).toBe("/");
  });
});

describe("첫 화면: 로그인 전", () => {
  it("로그인하지 않아도 이 기기에서 들어간 여행을 보여 준다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", role: "VIEW" }),
    );
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/trips/t-1": { status: 200, body: trip },
        "GET /api/trips/t-1/participants": { status: 200, body: [owner] },
      }).fetch,
    );
    renderApp("/");
    const section = await screen.findByRole("region", {
      name: "이 기기에서 들어간 여행",
    });
    expect(within(section).getByRole("link").getAttribute("href")).toBe(
      "/trips/t-1",
    );
    // 들어간 여행이 있으면 소개 대신 여행이 먼저 나온다. 로그인은 그 아래에 남는다.
    expect(
      screen.queryByText("여럿이 한 지도에서 여행을 같이 짜요"),
    ).toBeNull();
    expect(
      section.compareDocumentPosition(
        screen.getByRole("link", { name: "카카오로 시작하기" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("들어간 여행이 모두 사라졌으면 소개를 보여 준다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        "GET /api/me": problem(401, "UNAUTHORIZED"),
        "GET /api/trips/t-1": problem(401, "UNAUTHORIZED"),
        "GET /api/trips/t-1/participants": problem(401, "UNAUTHORIZED"),
      }).fetch,
    );
    renderApp("/");
    expect(
      await screen.findByRole("heading", {
        name: "여럿이 한 지도에서 여행을 같이 짜요",
      }),
    ).toBeTruthy();
    const steps = screen.getByRole("list", { name: "여행을 같이 짜는 순서" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(3);
  });

  it("카카오로 시작하기 버튼이 로그인 주소로 간다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ "GET /api/me": problem(401, "UNAUTHORIZED") }).fetch,
    );
    renderApp("/");
    const button = await screen.findByRole("link", {
      name: "카카오로 시작하기",
    });
    expect(button.getAttribute("href")).toBe("/oauth2/authorization/kakao");
    expect(
      screen.getByText(/초대 링크를 받았다면 로그인 없이 들어와요/),
    ).toBeTruthy();
  });

  it("로그인에 실패하고 돌아오면 안내한다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ "GET /api/me": problem(401, "UNAUTHORIZED") }).fetch,
    );
    renderApp("/?login=failed");
    expect(
      await screen.findByText(
        "카카오 로그인에 실패했어요. 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
  });

  it("API 서버가 꺼져 있으면 안내하고 로그인 버튼은 그대로 둔다", async () => {
    vi.stubGlobal("fetch", fakeFetch({}).fetch);
    renderApp("/");
    expect(
      await screen.findByText(
        "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
  });
});

describe("첫 화면: 인터넷이 없을 때 (결정 0077)", () => {
  function saveTrip(id: string, title: string, token: string | null) {
    localStorage.setItem(
      `tripcanvas.saved.${id}`,
      JSON.stringify({
        v: 1,
        trip: { ...trip, id, title },
        participants: [owner, minji, gone],
        savedAt: 1,
      }),
    );
    if (token !== null) {
      localStorage.setItem(`tripcanvas.token.${id}`, token);
    }
  }

  it("토큰이 있는 저장본을 보여 주고, 만료된 토큰이어도 연다", async () => {
    vi.stubGlobal("fetch", fakeFetch({}).fetch);
    saveTrip("t-1", "부산 2박 3일", makeToken({ trip: "t-1", exp: 1 }));
    saveTrip("t-2", "토큰 없는 여행", null);
    renderApp("/");
    const list = await screen.findByRole("region", {
      name: "이 기기에 저장된 여행",
    });
    const card = within(list).getByRole("link", { name: /부산 2박 3일/ });
    // 나간 사람은 카드에 그리지 않는다(결정 0091).
    expect(
      within(card).getByRole("img", { name: "참여자: 진수, 민지" }),
    ).toBeTruthy();
    expect(card.textContent).toContain("2명");
    expect(within(list).queryByText("토큰 없는 여행")).toBeNull();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "카카오로 시작하기" }),
    ).toBeNull();
  });
});

describe("첫 화면: 로그인 뒤", () => {
  it("내 여행을 다가오는 여행과 지난 여행으로 나눠 장소 수, 기간, 참여자와 함께 보여 준다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 2, 9));
    const past = {
      id: "t-0",
      title: "강릉 당일",
      startDate: "2026-01-10",
      endDate: "2026-01-10",
      region: "강릉",
      pinCount: 2,
      participants: [owner],
    };
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        "GET /api/me": { status: 200, body: { nickname: "진수" } },
        "GET /api/trips": {
          status: 200,
          body: [past, { ...trip, pinCount: 15, participants: [owner, minji] }],
        },
      }).fetch,
    );
    renderApp("/");
    const upcoming = await screen.findByRole("list", {
      name: "내가 만든 여행: 다가오는 여행",
    });
    const item = within(upcoming).getByRole("link");
    expect(item.getAttribute("href")).toBe("/trips/t-1");
    expect(item.textContent).toContain("부산 2박 3일");
    expect(item.textContent).toContain("3월 14일(토) – 16일(월)");
    expect(item.textContent).toContain("2박 3일");
    expect(item.textContent).toContain("장소 15곳");
    expect(item.textContent).toContain("D-12");
    expect(
      within(item).getByRole("img", { name: "참여자: 진수, 민지" }),
    ).toBeTruthy();

    const done = screen.getByRole("list", {
      name: "내가 만든 여행: 지난 여행",
    });
    expect(within(done).getByRole("link").textContent).toContain("당일치기");
    expect(within(done).getByRole("link").textContent).toContain("지난 여행");
    expect(screen.getByText("진수님")).toBeTruthy();
  });

  it("보관하면 카드가 접힌 '보관한 여행'으로 옮겨 가고, 되돌리면 돌아온다 (결정 0108)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 2, 2, 9));
    const user = userEvent.setup();
    const archivedAt = "2026-03-01T03:00:00.123456Z";
    const old = {
      id: "t-0",
      title: "강릉 당일",
      startDate: "2026-01-10",
      endDate: "2026-01-10",
      region: "강릉",
      pinCount: 2,
      participants: [owner],
      archivedAt: "2026-02-01T00:00:00Z",
    };
    const api = fakeFetch({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "GET /api/trips": {
        status: 200,
        body: [old, { ...trip, pinCount: 15, participants: [owner] }],
      },
      "PUT /api/trips/t-1/archive": {
        status: 200,
        body: { ...trip, country: "KR", timeZone: null, archivedAt },
      },
      // 되돌린 여행은 archivedAt이 없다.
      "DELETE /api/trips/t-1/archive": {
        status: 200,
        body: { ...trip, country: "KR", timeZone: null },
      },
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp("/");

    await screen.findByRole("list", { name: "내가 만든 여행: 다가오는 여행" });
    // 보관한 여행은 처음에 접혀 있다.
    const toggle = screen.getByRole("button", { name: /^보관한 여행/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.textContent).toContain("1");
    expect(
      screen.queryByRole("list", { name: "내가 만든 여행: 보관한 여행" }),
    ).toBeNull();
    expect(
      screen.queryByRole("list", { name: "내가 만든 여행: 지난 여행" }),
    ).toBeNull();

    await user.click(
      screen.getByRole("button", { name: "부산 2박 3일 보관하기" }),
    );
    expect(
      await screen.findByText("‘부산 2박 3일’을 보관했어요.", { exact: false }),
    ).toBeTruthy();
    const put = api.calls.find((c) => c.method === "PUT");
    expect(put?.url).toBe("/api/trips/t-1/archive");
    expect(put?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");
    expect(
      screen.queryByRole("list", { name: "내가 만든 여행: 다가오는 여행" }),
    ).toBeNull();
    expect(toggle.textContent).toContain("2");

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const archived = screen.getByRole("list", {
      name: "내가 만든 여행: 보관한 여행",
    });
    // 최근에 보관한 것부터다.
    expect(
      within(archived)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/trips/t-1", "/trips/t-0"]);

    await user.click(
      within(archived).getByRole("button", {
        name: "부산 2박 3일 보관 되돌리기",
      }),
    );
    const upcoming = await screen.findByRole("list", {
      name: "내가 만든 여행: 다가오는 여행",
    });
    expect(within(upcoming).getByRole("link").getAttribute("href")).toBe(
      "/trips/t-1",
    );
    expect(
      screen.getByText("‘부산 2박 3일’을 목록으로 되돌렸어요."),
    ).toBeTruthy();
    expect(toggle.textContent).toContain("1");
  });

  it("이 기기에서 초대로 들어간 여행을 함께 보여 주고, 거절된 토큰은 지운다", async () => {
    const joined = {
      id: "t-9",
      title: "제주 3박 4일",
      startDate: "2099-05-01",
      endDate: "2099-05-04",
      region: "제주",
    };
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    localStorage.setItem(
      "tripcanvas.token.t-9",
      makeToken({ trip: "t-9", sub: "p-minji" }),
    );
    localStorage.setItem("tripcanvas.token.t-8", makeToken({ trip: "t-8" }));
    const api = fakeFetch({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "GET /api/trips": {
        status: 200,
        body: [{ ...trip, pinCount: 0, participants: [owner] }],
      },
      "GET /api/trips/t-9": { status: 200, body: joined },
      "GET /api/trips/t-9/participants": {
        status: 200,
        body: [owner, minji, gone],
      },
      "GET /api/trips/t-8": problem(401, "UNAUTHORIZED"),
      "GET /api/trips/t-8/participants": problem(401, "UNAUTHORIZED"),
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp("/");

    const section = await screen.findByRole("region", {
      name: "초대받은 여행",
    });
    const item = within(section).getByRole("link");
    expect(item.getAttribute("href")).toBe("/trips/t-9");
    expect(item.textContent).toContain("제주 3박 4일");
    expect(item.textContent).not.toContain("장소");
    // 나간 사람은 카드에 그리지 않는다(결정 0091).
    expect(
      within(item).getByRole("img", { name: "참여자: 진수, 민지" }),
    ).toBeTruthy();
    expect(item.textContent).toContain("2명");
    // 내가 만든 여행은 토큰이 있어도 다시 받지 않는다.
    expect(api.calls.some((c) => c.url === "/api/trips/t-1")).toBe(false);
    await waitFor(() =>
      expect(localStorage.getItem("tripcanvas.token.t-8")).toBeNull(),
    );
  });

  it("로그아웃하면 CSRF 토큰을 담아 보내고 만든 사람의 토큰을 지운다", async () => {
    const api = fakeFetch({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "GET /api/trips": {
        status: 200,
        body: [{ ...trip, pinCount: 0, participants: [owner] }],
      },
      "POST /api/logout": { status: 204 },
    });
    vi.stubGlobal("fetch", api.fetch);
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    localStorage.setItem("tripcanvas.saved.t-1", "{}");
    renderApp("/");
    await screen.findByRole("list", { name: /^내가 만든 여행/ });

    await userEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    expect(
      await screen.findByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
    const logout = api.calls.find((c) => c.url === "/api/logout");
    expect(logout?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
    // 끊겼을 때 보려고 둔 여행 정보도 지운다(결정 0077).
    expect(localStorage.getItem("tripcanvas.saved.t-1")).toBeNull();
  });
});

describe("여행 만들기", () => {
  function setup(createReply: Parameters<typeof fakeFetch>[0][string]) {
    const api = fakeFetch({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "GET /api/trips": { status: 200, body: [] },
      "POST /api/trips": createReply,
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp("/");
    return api;
  }

  it("여행이 없으면 만들기 폼을 바로 보여 주고, 규칙에 어긋나면 칸마다 안내한다", async () => {
    const api = setup({ status: 500 });
    await userEvent.click(
      await screen.findByRole("button", { name: "여행 만들기" }),
    );

    expect(screen.getByText("제목을 넣어 주세요.")).toBeTruthy();
    expect(screen.getByText("시작 날짜를 골라 주세요.")).toBeTruthy();
    expect(screen.getByText("끝 날짜를 골라 주세요.")).toBeTruthy();
    expect(screen.getByText("지역을 넣어 주세요.")).toBeTruthy();
    expect(api.calls.some((c) => c.method === "POST")).toBe(false);

    fireEvent.change(screen.getByLabelText("시작 날짜"), {
      target: { value: "2026-03-16" },
    });
    fireEvent.change(screen.getByLabelText("끝 날짜"), {
      target: { value: "2026-03-14" },
    });
    expect(
      screen.getByText("끝 날짜는 시작 날짜와 같거나 뒤여야 해요."),
    ).toBeTruthy();
  });

  it("만들면 토큰을 저장하고 여행 화면으로 간다", async () => {
    const token = makeToken({ trip: "t-1" });
    const api = setup({ status: 201, body: { trip, participantToken: token } });
    await userEvent.type(
      await screen.findByLabelText("제목"),
      "  부산 2박 3일 ",
    );
    fireEvent.change(screen.getByLabelText("시작 날짜"), {
      target: { value: "2026-03-14" },
    });
    fireEvent.change(screen.getByLabelText("끝 날짜"), {
      target: { value: "2026-03-16" },
    });
    await userEvent.type(screen.getByLabelText("지역"), "부산");
    expect(screen.getByText(/Day 3개가 만들어져요/)).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "여행 만들기" }));

    // 주소 칸은 처음부터 있다. 서버 응답 뒤의 이동은 나눠 그려질 수 있어 글이 바뀔 때까지 기다린다.
    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe("/trips/t-1"),
    );
    const create = api.calls.find(
      (c) => c.method === "POST" && c.url === "/api/trips",
    );
    expect(create?.body).toEqual({
      title: "부산 2박 3일",
      startDate: "2026-03-14",
      endDate: "2026-03-16",
      region: "부산",
      country: "KR",
      // 고르지 않은 시간대는 빈 글로 보낸다(결정 0095)
      timeZone: "",
    });
    expect(create?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(token);
  });

  it("서버가 입력을 거절하면 폼에 안내한다", async () => {
    setup(problem(400, "VALIDATION"));
    await userEvent.type(await screen.findByLabelText("제목"), "부산");
    fireEvent.change(screen.getByLabelText("시작 날짜"), {
      target: { value: "2026-03-14" },
    });
    fireEvent.change(screen.getByLabelText("끝 날짜"), {
      target: { value: "2026-03-14" },
    });
    await userEvent.type(screen.getByLabelText("지역"), "부산");
    await userEvent.click(screen.getByRole("button", { name: "여행 만들기" }));
    expect(
      await screen.findByText("입력한 내용을 다시 확인해 주세요."),
    ).toBeTruthy();
  });
});

describe("여행 복사 (결정 0079)", () => {
  it("카드에서 복사하면 새 여행을 만들고, 새 여행 문서를 열 때 복사본을 넣는다", async () => {
    localStorage.setItem(
      "tripcanvas.token.t-1",
      makeToken({ trip: "t-1", sub: "p-owner" }),
    );
    const copied = { ...trip, id: "t-2", title: "부산 2박 3일 복사본" };
    const api = fakeFetch({
      "GET /api/me": { status: 200, body: { nickname: "진수" } },
      "GET /api/trips": {
        status: 200,
        body: [{ ...trip, pinCount: 1, participants: [owner] }],
      },
      "POST /api/trips": {
        status: 201,
        body: {
          trip: copied,
          participantToken: makeToken({ trip: "t-2", sub: "p-new" }),
        },
      },
      // 목록을 띄운 사이 남이 기간을 하루 늘렸다. 복사는 다시 받은 기간을 쓴다.
      "GET /api/trips/t-1": {
        status: 200,
        body: { ...trip, endDate: "2026-03-17" },
      },
      "GET /api/trips/t-2": { status: 200, body: copied },
      "GET /api/trips/t-2/participants": {
        status: 200,
        body: [{ ...owner, id: "p-new" }],
      },
      "GET /api/trips/t-2/invites": {
        status: 200,
        body: { edit: "e-2", view: "v-2" },
      },
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp("/");

    await userEvent.click(
      await screen.findByRole("button", {
        name: "부산 2박 3일 복사해서 새 여행",
      }),
    );
    const dialog = screen.getByRole("dialog", { name: "복사해서 새 여행" });
    expect(within(dialog).getByRole("status").textContent).toContain(
      "불러오는 중",
    );
    // 만든 사람 토큰을 받은 뒤에 문서에 잇는다. 응답과 그리기가 끝날 때까지 기다린다.
    await waitFor(() =>
      expect(fakeConnection.connectTrip).toHaveBeenCalledWith(
        expect.objectContaining({ tripId: "t-1", persistLocally: true }),
      ),
    );
    // 서버와 맞춘 문서에 장소 하나가 있다.
    const { createKakaoPin } = await import("./collab/pins");
    createKakaoPin(
      fakeConnection.lastDoc(),
      { placeId: "77", query: "부산타워", name: "타워" },
      { participantId: "p-owner", origin: "test" },
    );
    fakeConnection.emit({ status: "synced" });

    expect(await within(dialog).findByText(/장소 1곳/)).toBeTruthy();
    await userEvent.click(
      within(dialog).getByRole("button", { name: "복사해서 만들기" }),
    );

    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe("/trips/t-2"),
    );
    const create = api.calls.find(
      (c) => c.method === "POST" && c.url === "/api/trips",
    );
    expect(create?.body).toEqual({
      title: "부산 2박 3일 복사본",
      startDate: "2026-03-14",
      endDate: "2026-03-17",
      region: "부산",
      country: "KR",
      timeZone: "",
    });
    await waitFor(() =>
      expect(fakeConnection.connectTrip).toHaveBeenLastCalledWith(
        expect.objectContaining({ tripId: "t-2" }),
      ),
    );
    const { readPins } = await import("./collab/pins");
    const pins = readPins(fakeConnection.lastDoc());
    expect(pins).toHaveLength(1);
    expect(pins[0]).toMatchObject({
      name: "타워",
      createdBy: "p-new",
      kakao: { placeId: "77", query: "부산타워" },
    });
    // 서버와 맞췄고 보낼 것이 없으니 둔 복사본을 지운다.
    await waitFor(() =>
      expect(localStorage.getItem("tripcanvas.copy.t-2")).toBeNull(),
    );
  });
});
