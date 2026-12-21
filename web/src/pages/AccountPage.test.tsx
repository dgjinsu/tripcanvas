// @vitest-environment jsdom
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, makeToken, problem } from "../test/helpers";
import { renderApp } from "../test/renderApp";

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
const busan = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
  pinCount: 4,
  participants: [owner, minji],
};
const alone = {
  id: "t-2",
  title: "혼자 가는 강릉",
  startDate: "2027-05-01",
  endDate: "2027-05-02",
  region: "강릉",
  pinCount: 0,
  participants: [owner],
};
/** 초대받아 들어간 남의 여행 */
const joined = {
  id: "t-9",
  title: "친구네 제주",
  startDate: "2027-06-01",
  endDate: "2027-06-03",
  region: "제주",
};

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=csrf-1";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** 로그인한 사람. 로그아웃하거나 탈퇴하면 `GET /api/me`가 401이 된다. */
function loggedIn(
  routes: Parameters<typeof fakeFetch>[0] = {},
  trips: unknown = [busan, alone],
) {
  let ended = false;
  const api = fakeFetch({
    "GET /api/me": () =>
      ended
        ? problem(401, "UNAUTHORIZED")
        : { status: 200, body: { nickname: "진수" } },
    "GET /api/trips": { status: 200, body: trips },
    "POST /api/logout": () => {
      ended = true;
      return { status: 204 };
    },
    "DELETE /api/me": () => {
      ended = true;
      return { status: 204 };
    },
    "GET /api/trips/t-9": { status: 200, body: joined },
    "GET /api/trips/t-9/participants": { status: 200, body: [minji] },
    ...routes,
  });
  vi.stubGlobal("fetch", api.fetch);
  return api;
}

function location() {
  return screen.getByTestId("location").textContent;
}

describe("계정 화면 (결정 0089)", () => {
  it("내 여행 머리줄의 내 이름을 누르면 계정 화면으로 가고, 우리가 가진 값만 보여 준다", async () => {
    loggedIn();
    renderApp("/");

    await userEvent.click(
      await screen.findByRole("link", { name: "진수님 계정" }),
    );

    expect(location()).toBe("/account");
    expect(screen.getByRole("heading", { name: "계정" })).toBeTruthy();
    expect(screen.getByText("카카오에서 받은 이름이에요.")).toBeTruthy();
    const facts = screen.getByRole("region", {
      name: "트립캔버스가 가진 정보",
    });
    expect(await within(facts).findByText("2개")).toBeTruthy();
    expect(within(facts).getByText("연결됨")).toBeTruthy();
    expect(
      within(facts).getByText(/프로필 사진, 이메일, 전화번호는 받지 않아요/),
    ).toBeTruthy();
    // 고치는 칸은 없다.
    expect(screen.queryByRole("textbox")).toBeNull();
    const help = screen.getByRole("region", { name: "도움" });
    expect(
      within(help)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["/help", "/terms", "/privacy"]);
  });

  it("약관에 동의한 날을 보여 준다 (결정 0093)", async () => {
    loggedIn({
      "GET /api/me": {
        status: 200,
        body: {
          nickname: "진수",
          consent: {
            termsVersion: "2026-12-21",
            privacyVersion: "2026-12-21",
            agreedAt: "2026-12-21T12:00:00Z",
          },
          consentRequired: false,
        },
      },
    });
    renderApp("/account");

    const facts = await screen.findByRole("region", {
      name: "트립캔버스가 가진 정보",
    });
    const row = within(facts).getByText("약관 동의").parentElement;
    expect(row?.textContent).toBe("약관 동의2026년 12월 21일");
  });

  it("로그인하지 않았으면 첫 화면으로 간다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ "GET /api/me": problem(401, "UNAUTHORIZED") }).fetch,
    );
    renderApp("/account");

    expect(
      await screen.findByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
    expect(location()).toBe("/");
  });

  it("로그아웃하면 내가 만든 여행의 토큰을 지우고 첫 화면으로 간다", async () => {
    const api = loggedIn();
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    renderApp("/account");
    await screen.findByText("2개");

    await userEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    expect(
      await screen.findByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
    expect(location()).toBe("/");
    expect(
      api.calls.find((call) => call.url === "/api/logout")?.headers[
        "X-XSRF-TOKEN"
      ],
    ).toBe("csrf-1");
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
  });
});

describe("회원 탈퇴 (결정 0089)", () => {
  async function openDialog() {
    renderApp("/account");
    await screen.findByText("2개");
    await userEvent.click(screen.getByRole("button", { name: "회원 탈퇴" }));
    return screen.getByRole("dialog", { name: "탈퇴할까요?" });
  }

  it("지워지는 것, 함께 쓰는 여행, 남는 것을 보여 주고 한 번 더 묻는다. 취소하면 보내지 않는다", async () => {
    const api = loggedIn();
    const dialog = await openDialog();

    expect(within(dialog).getByText(/내가 만든 여행 2개/)).toBeTruthy();
    expect(
      within(dialog).getByText(/카카오 계정과 트립캔버스의 연결/),
    ).toBeTruthy();
    const shared = within(dialog).getByRole("region", {
      name: "다른 사람과 함께 쓰는 여행도 지워져요",
    });
    expect(
      within(shared)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["부산 2박 3일 · 나 말고 1명"]);
    expect(within(shared).getByText(/‘내보내기’로 받아 두세요/)).toBeTruthy();
    expect(
      within(dialog).getByText(/초대받아 들어간 여행은 그대로예요/),
    ).toBeTruthy();

    await userEvent.click(within(dialog).getByRole("button", { name: "취소" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.calls.some((call) => call.method === "DELETE")).toBe(false);
    expect(location()).toBe("/account");
  });

  it("혼자 쓰는 여행만 있으면 함께 쓰는 여행 안내가 없다", async () => {
    loggedIn({}, [alone]);
    renderApp("/account");
    await screen.findByText("1개");
    await userEvent.click(screen.getByRole("button", { name: "회원 탈퇴" }));

    const dialog = screen.getByRole("dialog", { name: "탈퇴할까요?" });
    expect(within(dialog).getByText(/내가 만든 여행 1개/)).toBeTruthy();
    expect(within(dialog).queryByText(/함께 쓰는 여행도 지워져요/)).toBeNull();
  });

  it("탈퇴하면 CSRF를 담아 DELETE /api/me를 보내고, 이 기기에서 내가 만든 여행만 지우고, 첫 화면에서 알린다", async () => {
    const api = loggedIn();
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    localStorage.setItem("tripcanvas.invite.t-1", "code-1");
    localStorage.setItem("tripcanvas.saved.t-1", "{}");
    localStorage.setItem("tripcanvas.visited.t-1", "[]");
    localStorage.setItem("tripcanvas.token.t-2", makeToken({ trip: "t-2" }));
    const joinedToken = makeToken({ trip: "t-9", sub: "p-minji" });
    localStorage.setItem("tripcanvas.token.t-9", joinedToken);
    const dialog = await openDialog();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "탈퇴하기" }),
    );

    expect(
      await screen.findByText("탈퇴했어요. 내가 만든 여행을 모두 지웠어요."),
    ).toBeTruthy();
    expect(location()).toBe("/");
    const withdraw = api.calls.find(
      (call) => call.method === "DELETE" && call.url === "/api/me",
    );
    expect(withdraw?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");
    for (const key of [
      "tripcanvas.token.t-1",
      "tripcanvas.invite.t-1",
      "tripcanvas.saved.t-1",
      "tripcanvas.visited.t-1",
      "tripcanvas.token.t-2",
    ]) {
      expect(localStorage.getItem(key), key).toBeNull();
    }
    // 초대받은 여행은 그대로라 계속 들어간다.
    expect(localStorage.getItem("tripcanvas.token.t-9")).toBe(joinedToken);
    expect(await screen.findByText("친구네 제주")).toBeTruthy();
  });

  it("탈퇴가 실패하면 대화상자 안에 알리고 이 기기의 여행을 지우지 않는다", async () => {
    loggedIn({ "DELETE /api/me": { status: 500 } });
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    const dialog = await openDialog();

    await userEvent.click(
      within(dialog).getByRole("button", { name: "탈퇴하기" }),
    );

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    );
    expect(
      within(dialog).getByRole("button", { name: "탈퇴하기" }),
    ).toHaveProperty("disabled", false);
    expect(location()).toBe("/account");
    expect(localStorage.getItem("tripcanvas.token.t-1")).not.toBeNull();
  });

  it("내가 만든 여행을 받지 못하면 탈퇴 단추를 누를 수 없고 다시 시도한다", async () => {
    let fail = true;
    loggedIn({
      "GET /api/trips": () =>
        fail ? { status: 500 } : { status: 200, body: [alone] },
    });
    renderApp("/account");

    expect(
      await screen.findByText(/지워질 여행을 불러오지 못했어요/),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "회원 탈퇴" })).toHaveProperty(
      "disabled",
      true,
    );

    fail = false;
    await userEvent.click(screen.getByRole("button", { name: "다시 시도" }));

    expect(await screen.findByText("1개")).toBeTruthy();
    expect(screen.getByRole("button", { name: "회원 탈퇴" })).toHaveProperty(
      "disabled",
      false,
    );
  });
});
