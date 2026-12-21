// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_VERSIONS } from "../legal/consent";
import { TERMS_VERSION } from "../legal/siteInfo";
import { fakeFetch, makeToken, problem } from "../test/helpers";
import { renderApp } from "../test/renderApp";

// 카카오로 로그인한 뒤의 약관 동의와 환영 화면(결정 0093).

const owner = {
  id: "p-owner",
  nickname: "진수",
  color: "#2563EB",
  owner: true,
};
const busan = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
  pinCount: 4,
  participants: [owner],
};
const AGREED_AT = "2026-12-21T12:00:00Z";
/** 지난 판에 동의한 사람. 개인정보 처리방침만 바뀌었다 */
const oldConsent = {
  termsVersion: TERMS_VERSION,
  privacyVersion: "2000-01-01",
  agreedAt: "2000-01-01T12:00:00Z",
};

beforeEach(() => {
  document.cookie = "XSRF-TOKEN=csrf-1";
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/**
 * 동의가 필요한 사람. 동의하면 `GET /api/me`도 바뀐다. 로그아웃하면 401이다.
 * `consent`가 null이면 처음 온 사람이다.
 */
function needsConsent(
  consent: typeof oldConsent | null,
  routes: Parameters<typeof fakeFetch>[0] = {},
  trips: unknown[] = [],
) {
  let state: "pending" | "agreed" | "out" = "pending";
  const me = () =>
    state === "agreed"
      ? {
          nickname: "진수",
          consent: { ...CURRENT_VERSIONS, agreedAt: AGREED_AT },
          consentRequired: false,
        }
      : { nickname: "진수", consent, consentRequired: true };
  const api = fakeFetch({
    "GET /api/me": () =>
      state === "out"
        ? problem(401, "UNAUTHORIZED")
        : { status: 200, body: me() },
    "POST /api/me/consent": () => {
      state = "agreed";
      return { status: 200, body: me() };
    },
    "POST /api/logout": () => {
      state = "out";
      return { status: 204 };
    },
    "GET /api/trips": { status: 200, body: trips },
    ...routes,
  });
  vi.stubGlobal("fetch", api.fetch);
  return api;
}

function location() {
  return screen.getByTestId("location").textContent;
}

describe("약관 동의 (결정 0093)", () => {
  it("처음 로그인하면 두 문서에 모두 체크해야 동의 단추를 누를 수 있다", async () => {
    needsConsent(null);
    renderApp("/");

    const title = await screen.findByRole("heading", {
      name: "반가워요, 처음 오셨네요",
    });
    // 로그인하고 돌아온 화면이다. 낭독기가 제목부터 읽는다.
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(screen.getByText("진수")).toBeTruthy();
    // 내 여행 목록은 동의한 뒤에 보여 준다.
    expect(screen.queryByRole("list", { name: /^내가 만든 여행/ })).toBeNull();
    // 처음 온 사람에게는 바뀐 문서가 없다.
    expect(screen.queryByText("바뀜")).toBeNull();

    const agree = screen.getByRole("button", { name: "동의하고 시작하기" });
    expect((agree as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByLabelText(/이용약관에 동의해요/));
    expect((agree as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(
      screen.getByLabelText(/개인정보 수집과 이용에 동의해요/),
    );
    expect((agree as HTMLButtonElement).disabled).toBe(false);
    // 하나를 풀면 모두 동의도 풀린다.
    const all = screen.getByLabelText<HTMLInputElement>("모두 동의해요");
    expect(all.checked).toBe(true);
    await userEvent.click(screen.getByLabelText(/이용약관에 동의해요/));
    expect(all.checked).toBe(false);
    expect((agree as HTMLButtonElement).disabled).toBe(true);
  });

  it("문서는 새 탭에서 열린다", async () => {
    needsConsent(null);
    renderApp("/");

    const terms = await screen.findByRole("link", {
      name: "이용약관 보기, 새 탭에서 열려요",
    });
    expect(terms.getAttribute("href")).toBe("/terms");
    expect(terms.getAttribute("target")).toBe("_blank");
    expect(
      screen
        .getByRole("link", { name: "개인정보 처리방침 보기, 새 탭에서 열려요" })
        .getAttribute("href"),
    ).toBe("/privacy");
  });

  it("동의하면 지금 판을 CSRF와 함께 보내고 환영 화면을 보여 준다", async () => {
    const api = needsConsent(null);
    renderApp("/");

    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );

    const welcome = await screen.findByRole("heading", {
      name: "진수님, 환영해요",
    });
    await waitFor(() => expect(document.activeElement).toBe(welcome));
    const sent = api.calls.find(
      (c) => c.method === "POST" && c.url === "/api/me/consent",
    );
    expect(sent?.body).toEqual(CURRENT_VERSIONS);
    expect(sent?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");

    const steps = screen.getByRole("list", {
      name: "트립캔버스를 쓰는 세 걸음",
    });
    expect(
      within(steps)
        .getAllByRole("listitem")
        .map(
          (item) =>
            item.querySelector(".welcome-step-title strong")?.textContent,
        ),
    ).toEqual(["장소 모으기", "투표로 정하기", "동선 짜기"]);
    expect(
      screen
        .getByRole("link", { name: "견본 여행 둘러보기" })
        .getAttribute("href"),
    ).toBe("/demo");
    expect(
      screen.getByRole("link", { name: "진수님 계정" }).getAttribute("href"),
    ).toBe("/account");
  });

  it("환영 화면의 새 여행 만들기는 여행 만들기 칸을 연다", async () => {
    needsConsent(null);
    renderApp("/");
    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );

    await userEvent.click(
      await screen.findByRole("button", { name: "새 여행 만들기" }),
    );

    expect(await screen.findByLabelText("제목")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "진수님, 환영해요" })).toBe(
      null,
    );
    expect(location()).toBe("/");
  });

  it("환영 화면은 한 번만 보인다. 다시 열면 내 여행 목록이다", async () => {
    needsConsent(null, {}, [busan]);
    const first = renderApp("/");
    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );
    await screen.findByRole("heading", { name: "진수님, 환영해요" });
    first.unmount();

    renderApp("/");

    expect(
      await screen.findByRole("list", { name: /^내가 만든 여행/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "진수님, 환영해요" })).toBe(
      null,
    );
  });

  it("동의하지 않으면 로그아웃하고 첫 화면에서 가입하지 않았다고 알린다", async () => {
    const api = needsConsent(null);
    renderApp("/");

    await userEvent.click(
      await screen.findByRole("button", { name: "동의하지 않아요" }),
    );

    expect(
      await screen.findByText(
        "약관에 동의하지 않아 가입하지 않았어요. 로그아웃했어요.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "카카오로 시작하기" }),
    ).toBeTruthy();
    const logout = api.calls.find((c) => c.url === "/api/logout");
    expect(logout?.headers["X-XSRF-TOKEN"]).toBe("csrf-1");
    expect(api.calls.some((c) => c.url === "/api/me/consent")).toBe(false);
  });

  it("판이 바뀌었으면 바뀐 문서를 표시하고, 다시 동의하면 환영 없이 내 여행 목록으로 간다", async () => {
    needsConsent(oldConsent, {}, [busan]);
    renderApp("/");

    expect(
      await screen.findByRole("heading", { name: "약관이 바뀌었어요" }),
    ).toBeTruthy();
    const changed = screen.getAllByText("바뀜");
    expect(changed).toHaveLength(1);
    expect(changed[0]?.closest("label")?.textContent).toMatch(
      /개인정보 수집과 이용에 동의해요/,
    );
    expect(
      screen.getByRole("link", { name: "계정 설정" }).getAttribute("href"),
    ).toBe("/account");

    await userEvent.click(screen.getByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 계속하기" }),
    );

    expect(
      await screen.findByRole("list", { name: /^내가 만든 여행/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "진수님, 환영해요" })).toBe(
      null,
    );
  });

  it("바뀐 판을 거절하면 여느 로그아웃처럼 내가 만든 여행의 토큰을 지운다", async () => {
    needsConsent(oldConsent, {}, [busan]);
    localStorage.setItem("tripcanvas.token.t-1", makeToken({ trip: "t-1" }));
    localStorage.setItem("tripcanvas.token.t-9", makeToken({ trip: "t-9" }));
    renderApp("/");

    await userEvent.click(
      await screen.findByRole("button", { name: "동의하지 않아요" }),
    );

    expect(
      await screen.findByText(
        "바뀐 약관에 동의하지 않아 로그아웃했어요. 만든 여행은 그대로 있어요.",
      ),
    ).toBeTruthy();
    expect(localStorage.getItem("tripcanvas.token.t-1")).toBeNull();
    // 초대받아 들어간 여행의 토큰은 남긴다.
    expect(localStorage.getItem("tripcanvas.token.t-9")).not.toBeNull();
  });

  it("그사이 판이 바뀌어 서버가 거절하면 새로 고치라고 알린다", async () => {
    needsConsent(null, {
      "POST /api/me/consent": problem(409, "CONSENT_OUTDATED"),
    });
    renderApp("/");

    await userEvent.click(await screen.findByLabelText("모두 동의해요"));
    await userEvent.click(
      screen.getByRole("button", { name: "동의하고 시작하기" }),
    );

    expect(
      await screen.findByText(
        "약관이 방금 바뀌었어요. 페이지를 새로 고친 뒤 다시 동의해 주세요.",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "새로 고치기" })).toBeTruthy();
    // 다시 누를 수 있다.
    expect(
      screen.getByRole<HTMLButtonElement>("button", {
        name: "동의하고 시작하기",
      }).disabled,
    ).toBe(false);
  });

  it("동의가 필요 없는 사람은 바로 내 여행 목록을 본다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        "GET /api/me": {
          status: 200,
          body: {
            nickname: "진수",
            consent: { ...CURRENT_VERSIONS, agreedAt: AGREED_AT },
            consentRequired: false,
          },
        },
        "GET /api/trips": { status: 200, body: [busan] },
      }).fetch,
    );
    renderApp("/");

    expect(
      await screen.findByRole("list", { name: /^내가 만든 여행/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /동의하고/ })).toBeNull();
  });

  it("로그인 단추 아래에 로그인한 뒤 동의를 받는다고 적는다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ "GET /api/me": problem(401, "UNAUTHORIZED") }).fetch,
    );
    renderApp("/");

    // 문서 이름이 링크라 글이 나뉜다. 문단 전체의 글로 찾는다.
    const notes = await screen.findAllByText(
      (_, element) =>
        element?.tagName === "P" &&
        element.textContent ===
          "로그인한 뒤 이용약관과 개인정보 처리방침에 동의를 받아요.",
    );
    expect(notes.length).toBeGreaterThan(0);
  });
});
