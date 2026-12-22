// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_VERSIONS } from "./legal/consent";
import { axeViolations } from "./test/axe";
import { fakeFetch, problem, type FakeReply } from "./test/helpers";
import { renderApp } from "./test/renderApp";

// 지도 밖 화면의 접근성 자동 점검(결정 0111). 화면마다 axe 위반이 없어야 한다.
// 대비는 jsdom이 그리지 않아 브라우저 E2E(e2e/a11y.e2e.ts)가 본다.

const trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
  country: "KR",
};
const owner = { id: "p-1", nickname: "진수", color: "#2563EB", owner: true };
const minji = { id: "p-2", nickname: "민지", color: "#DB2777", owner: false };
const agreed = {
  nickname: "진수",
  consent: { ...CURRENT_VERSIONS, agreedAt: "2026-12-21T00:00:00Z" },
  consentRequired: false,
};
const myTrips = [{ ...trip, pinCount: 12, participants: [owner, minji] }];

function serve(routes: Record<string, FakeReply>) {
  vi.stubGlobal("fetch", fakeFetch(routes).fetch);
}

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=csrf-1";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("접근성: 지도 밖 화면 (결정 0111)", () => {
  it("첫 화면(로그인 전)", async () => {
    serve({ "GET /api/me": problem(401, "UNAUTHORIZED") });
    renderApp("/");
    await screen.findByRole("link", { name: /카카오로 시작하기/ });
    expect(await axeViolations()).toEqual([]);
  });

  it("내 여행과 여행 만들기 칸", async () => {
    serve({
      "GET /api/me": { status: 200, body: agreed },
      "GET /api/trips": { status: 200, body: myTrips },
    });
    renderApp("/");
    await screen.findByRole("link", { name: /부산 2박 3일/ });
    expect(await axeViolations()).toEqual([]);

    await userEvent.click(screen.getByRole("button", { name: "새 여행" }));
    await screen.findByRole("textbox", { name: /제목/ });
    expect(await axeViolations()).toEqual([]);
  });

  it("약관 동의와 환영 화면", async () => {
    let consented = false;
    serve({
      "GET /api/me": () => ({
        status: 200,
        body: consented
          ? agreed
          : { nickname: "진수", consent: null, consentRequired: true },
      }),
      "POST /api/me/consent": () => {
        consented = true;
        return { status: 200, body: agreed };
      },
      "GET /api/trips": { status: 200, body: [] },
    });
    renderApp("/");
    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    expect(await axeViolations()).toEqual([]);

    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );
    await screen.findByRole("heading", { name: /환영해요/ });
    expect(await axeViolations()).toEqual([]);
  });

  it("초대 입장", async () => {
    serve({
      "GET /api/invites/code-a": {
        status: 200,
        body: { trip, role: "EDIT", participants: [owner, minji], pinCount: 5 },
      },
    });
    renderApp("/join/code-a");
    await screen.findByLabelText("지도에 보일 이름");
    expect(await axeViolations()).toEqual([]);
  });

  it("계정과 탈퇴 다이얼로그", async () => {
    serve({
      "GET /api/me": { status: 200, body: agreed },
      "GET /api/trips": { status: 200, body: myTrips },
    });
    renderApp("/account");
    await userEvent.click(
      await screen.findByRole("button", { name: "회원 탈퇴" }),
    );
    await screen.findByRole("dialog", { name: "탈퇴할까요?" });
    expect(await axeViolations()).toEqual([]);
  });

  it.each(["/terms", "/privacy", "/help", "/no/such/page"])(
    "%s",
    async (path) => {
      serve({});
      renderApp(path);
      await screen.findByRole("main");
      expect(await axeViolations()).toEqual([]);
    },
  );
});
