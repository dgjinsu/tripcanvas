// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeConnection } from "../test/fakeConnection";
import { fakeFetch, makeToken, problem, type FakeReply } from "../test/helpers";
import { renderApp } from "../test/renderApp";

vi.mock("../realtime/tripConnection", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  connectTrip: (await import("../test/fakeConnection")).fakeConnection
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

function invite(overrides: object = {}) {
  return {
    status: 200,
    body: {
      trip,
      role: "EDIT",
      participants: [owner, minji],
      pinCount: 15,
      ...overrides,
    },
  };
}

function setup(routes: Record<string, FakeReply>, path = "/join/code-a") {
  const api = fakeFetch(routes);
  vi.stubGlobal("fetch", api.fetch);
  renderApp(path);
  return api;
}

const location = () => screen.getByTestId("location").textContent;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  fakeConnection.reset();
});

describe("입장 화면", () => {
  it("여행 정보, 장소 수, 참여자 수를 보여 주고 이미 쓰는 색은 못 고른다", async () => {
    setup({ "GET /api/invites/code-a": invite() });
    expect(
      await screen.findByRole("heading", { name: "부산 2박 3일" }),
    ).toBeTruthy();
    expect(screen.getByText("장소 15곳")).toBeTruthy();
    expect(screen.getByText("2명 참여 중")).toBeTruthy();
    expect(screen.getByText("3월 14일(토) – 16일(월)")).toBeTruthy();

    expect(
      screen.getByRole("radio", { name: "파랑, 이미 쓰는 색" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen.getByRole("radio", { name: "분홍, 이미 쓰는 색" }),
    ).toHaveProperty("disabled", true);
    expect(screen.getByRole("radio", { name: "초록" })).toHaveProperty(
      "checked",
      true,
    );
    expect(
      screen.getByText("파랑, 분홍은 이미 다른 사람이 쓰고 있어요."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    ).toBeTruthy();
  });

  it("마우스를 쓰는 기기에서는 이름 칸에 바로 초점을 둔다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: fine)",
    }));
    setup({ "GET /api/invites/code-a": invite() });
    const name = await screen.findByLabelText("지도에 보일 이름");
    await vi.waitFor(() => expect(document.activeElement).toBe(name));
  });

  it("보기용 링크면 보기 전용으로 들어간다고 알린다", async () => {
    setup({ "GET /api/invites/code-a": invite({ role: "VIEW" }) });
    expect(
      await screen.findByRole("button", { name: "보기 전용으로 입장하기" }),
    ).toBeTruthy();
    expect(
      screen.getByText("보기용 링크예요. 들어가면 내용을 볼 수만 있어요."),
    ).toBeTruthy();
  });

  it("처음 왔으면 닉네임과 색으로 들어가고 토큰과 초대 코드를 저장한다", async () => {
    const token = makeToken({ trip: "t-1", sub: "p-new" });
    const api = setup({
      "GET /api/invites/code-a": invite(),
      "POST /api/invites/code-a/join": {
        status: 200,
        body: {
          tripId: "t-1",
          participantId: "p-new",
          role: "EDIT",
          participantToken: token,
        },
      },
    });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      " 준호 ",
    );
    await userEvent.click(screen.getByRole("radio", { name: "보라" }));
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );

    await vi.waitFor(() => expect(location()).toBe("/trips/t-1"));
    const join = api.calls.find((c) => c.method === "POST");
    expect(join?.body).toEqual({ nickname: "준호", color: "#7048E8" });
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBe(token);
    expect(localStorage.getItem("tripcanvas.invite.t-1")).toBe("code-a");
  });

  it("닉네임이 비면 보내지 않고 안내한다", async () => {
    const api = setup({ "GET /api/invites/code-a": invite() });
    await userEvent.click(
      await screen.findByRole("button", { name: "편집자로 입장하기" }),
    );
    expect(screen.getByText("이름을 넣어 주세요.")).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole("textbox", { name: "지도에 보일 이름" }),
    );
    expect(api.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("전에 들어왔는데 이름을 고르지 않았으면 첫 이름으로 초점을 옮긴다", async () => {
    const api = setup({ "GET /api/invites/code-a": invite() });
    await userEvent.click(
      await screen.findByRole("button", { name: "전에 들어왔어요" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );
    expect(screen.getByText("이름을 하나 골라 주세요.")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getAllByRole("radio")[0]);
    expect(api.calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("전에 들어왔으면 목록에서 이름을 고른다. 만든 사람은 목록에 없다", async () => {
    const token = makeToken({ trip: "t-1", sub: "p-minji" });
    const api = setup({
      "GET /api/invites/code-a": invite(),
      "POST /api/invites/code-a/join": {
        status: 200,
        body: {
          tripId: "t-1",
          participantId: "p-minji",
          role: "EDIT",
          participantToken: token,
        },
      },
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "전에 들어왔어요" }),
    );
    expect(screen.queryByRole("radio", { name: /진수/ })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /민지/ }));
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );

    await vi.waitFor(() => expect(location()).toBe("/trips/t-1"));
    expect(api.calls.find((c) => c.method === "POST")?.body).toEqual({
      participantId: "p-minji",
    });
  });

  it("만든 사람으로 들어오려다 403이면 카카오 로그인을 안내한다", async () => {
    setup({
      "GET /api/invites/code-a": invite(),
      "POST /api/invites/code-a/join": problem(403, "FORBIDDEN"),
    });
    await userEvent.click(
      await screen.findByRole("button", { name: "전에 들어왔어요" }),
    );
    await userEvent.click(screen.getByRole("radio", { name: /민지/ }));
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );
    expect(
      await screen.findByText("만든 사람은 카카오로 로그인해서 들어와요."),
    ).toBeTruthy();
  });

  it("이미 있는 닉네임을 넣으면 전에 들어왔는지 한 번 묻는다", async () => {
    const api = setup({ "GET /api/invites/code-a": invite() });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      "민지",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );

    expect(
      screen.getByText("‘민지’ 이름이 이미 있어요. 전에 들어왔나요?"),
    ).toBeTruthy();
    expect(api.calls.some((c) => c.method === "POST")).toBe(false);

    await userEvent.click(
      screen.getByRole("button", { name: "네, 제 이름이에요" }),
    );
    expect(screen.getByRole("radio", { name: /민지/ })).toHaveProperty(
      "checked",
      true,
    );
  });

  it("없는 링크와 만료된 링크를 안내한다 (W52)", async () => {
    setup({ "GET /api/invites/code-a": problem(404, "NOT_FOUND") });
    expect(
      await screen.findByRole("heading", {
        name: "이 초대 링크로는 들어갈 수 없어요",
      }),
    ).toBeTruthy();
    expect(screen.getByText("주소 일부가 빠졌을 수 있어요")).toBeTruthy();
    expect(screen.queryByText("링크가 만료되었어요")).toBeNull();
    expect(screen.getByText("초대한 사람에게 새 링크 받기")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "처음 화면으로" }).getAttribute("href"),
    ).toBe("/");
    // 다시 시도해도 같은 링크라 다시 시도 버튼을 두지 않는다.
    expect(screen.queryByRole("button", { name: "다시 시도" })).toBeNull();
    cleanup();

    setup(
      { "GET /api/invites/code-b": problem(410, "INVITE_EXPIRED") },
      "/join/code-b",
    );
    expect(await screen.findByText("링크가 만료되었어요")).toBeTruthy();
    expect(screen.queryByText("주소 일부가 빠졌을 수 있어요")).toBeNull();
  });

  it("고른 색을 방금 다른 사람이 쓰면 안내하고 색을 다시 받는다", async () => {
    let calls = 0;
    const api = setup({
      "GET /api/invites/code-a": () => {
        calls += 1;
        const joo = {
          id: "p-joo",
          nickname: "준",
          color: "#047857",
          owner: false,
        };
        return invite({
          participants: calls === 1 ? [owner, minji] : [owner, minji, joo],
        });
      },
      "POST /api/invites/code-a/join": problem(409, "COLOR_TAKEN"),
    });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      "준호",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );

    expect(
      await screen.findByText(
        "그 색은 방금 다른 사람이 골랐어요. 다른 색을 골라 주세요.",
      ),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "초록, 이미 쓰는 색" }),
      ).toHaveProperty("disabled", true),
    );
    expect(screen.getByRole("radio", { name: "주황" })).toHaveProperty(
      "checked",
      true,
    );
    expect(
      api.calls.filter((c) => c.url === "/api/invites/code-a"),
    ).toHaveLength(2);
  });

  it("참여자 목록을 다시 받지 못하면 거절된 색을 다시 고르지 않는다", async () => {
    let calls = 0;
    const api = setup({
      "GET /api/invites/code-a": () => {
        calls += 1;
        return calls === 1
          ? invite({ participants: [owner, minji] })
          : { status: 502 };
      },
      "POST /api/invites/code-a/join": problem(409, "COLOR_TAKEN"),
    });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      "준호",
    );
    const enter = screen.getByRole("button", { name: "편집자로 입장하기" });
    await userEvent.click(enter);

    await vi.waitFor(() =>
      expect(
        screen.getByRole("radio", { name: "초록, 이미 쓰는 색" }),
      ).toHaveProperty("disabled", true),
    );
    expect(screen.getByRole("radio", { name: "주황" })).toHaveProperty(
      "checked",
      true,
    );

    await userEvent.click(enter);
    await vi.waitFor(() =>
      expect(
        api.calls
          .filter((c) => c.url === "/api/invites/code-a/join")
          .map((c) => c.body),
      ).toEqual([
        { nickname: "준호", color: "#047857" },
        { nickname: "준호", color: "#B45309" },
      ]),
    );
  });

  it("거절된 색도 다시 받은 목록에 주인이 없으면 다시 고를 수 있다 (결정 0091)", async () => {
    // 초록을 고른 사람이 그사이 나갔다. 지금 있는 사람만 색을 차지한다.
    setup({
      "GET /api/invites/code-a": invite({ participants: [owner, minji] }),
      "POST /api/invites/code-a/join": problem(409, "COLOR_TAKEN"),
    });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      "준호",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );

    expect(
      await screen.findByText(
        "그 색은 방금 다른 사람이 골랐어요. 다른 색을 골라 주세요.",
      ),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(screen.getByRole("radio", { name: "초록" })).toHaveProperty(
        "disabled",
        false,
      ),
    );
  });

  it("색이 모두 찼다는 응답이면 이름 고르기로 바꾼다", async () => {
    setup({
      "GET /api/invites/code-a": invite(),
      "POST /api/invites/code-a/join": problem(409, "NO_COLOR_LEFT"),
    });
    await userEvent.type(
      await screen.findByLabelText("지도에 보일 이름"),
      "준호",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "편집자로 입장하기" }),
    );
    expect(
      await screen.findByText(
        "자리가 다 찼어요. 전에 들어왔다면 내 이름을 골라 주세요.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "전에 들어왔어요" }),
    ).toHaveProperty("ariaPressed", "true");
  });

  it("이 기기에 그 여행의 쓸 수 있는 토큰이 있으면 바로 여행으로 보낸다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    setup({ "GET /api/invites/code-a": invite() });
    await vi.waitFor(() => expect(location()).toBe("/trips/t-1"));
  });

  it("이 코드로 들어온 적이 있으면 서버에 묻지 않고 바로 보낸다", async () => {
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    localStorage.setItem("tripcanvas.invite.t-1", "code-a");
    const api = setup({});
    await vi.waitFor(() => expect(location()).toBe("/trips/t-1"));
    expect(api.calls.some((c) => c.url.startsWith("/api/invites"))).toBe(false);
  });
});
