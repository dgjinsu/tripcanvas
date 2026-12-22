import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeFetch, problem } from "../test/helpers";
import {
  ApiError,
  apiRequest,
  buildHeaders,
  readCookie,
  readRetryAfter,
} from "./client";
import { errorMessage } from "./errorMessages";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("readCookie", () => {
  it("이름이 같은 쿠키 값을 꺼낸다", () => {
    expect(readCookie("a=1; XSRF-TOKEN=abc%3D; b=2", "XSRF-TOKEN")).toBe(
      "abc=",
    );
    expect(readCookie("MY-XSRF-TOKEN=x", "XSRF-TOKEN")).toBeNull();
    expect(readCookie("", "XSRF-TOKEN")).toBeNull();
  });
});

describe("buildHeaders", () => {
  it("세션으로 보내는 POST에는 CSRF 토큰을 담는다", () => {
    expect(
      buildHeaders("POST", { type: "session" }, "XSRF-TOKEN=t1", true),
    ).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-XSRF-TOKEN": "t1",
    });
  });

  it("GET에는 CSRF 토큰을 담지 않는다", () => {
    expect(
      buildHeaders("GET", { type: "session" }, "XSRF-TOKEN=t1", false),
    ).toEqual({
      Accept: "application/json",
    });
  });

  it("참여자 요청에는 Bearer 토큰을 붙이고 CSRF 토큰은 담지 않는다", () => {
    expect(
      buildHeaders(
        "GET",
        { type: "participant", token: "jwt" },
        "XSRF-TOKEN=t1",
        false,
      ),
    ).toEqual({ Accept: "application/json", Authorization: "Bearer jwt" });
  });

  it("인증 없는 POST에는 아무것도 붙이지 않는다", () => {
    expect(
      buildHeaders("POST", { type: "none" }, "XSRF-TOKEN=t1", true),
    ).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
    });
  });
});

describe("apiRequest", () => {
  it("실패하면 ProblemDetail의 code를 담아 던진다", async () => {
    const { fetch } = fakeFetch({
      "GET /api/invites/x": problem(410, "INVITE_EXPIRED"),
    });
    vi.stubGlobal("fetch", fetch);
    const error = await apiRequest("GET", "/api/invites/x").catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 410, code: "INVITE_EXPIRED" });
  });

  it("서버에 닿지 못하면 상태 0으로 던진다", async () => {
    vi.stubGlobal("fetch", fakeFetch({}).fetch);
    await expect(apiRequest("GET", "/api/me")).rejects.toMatchObject({
      status: 0,
    });
  });

  it("204면 undefined를 돌려준다", async () => {
    vi.stubGlobal("fetch", fakeFetch({ "GET /api/x": { status: 204 } }).fetch);
    await expect(apiRequest("GET", "/api/x")).resolves.toBeUndefined();
  });
});

describe("errorMessage", () => {
  const e = (status: number, code: string | null) =>
    new ApiError(status, code, null);

  it("사진 오류를 나눠 안내한다(결정 0034)", () => {
    expect(errorMessage(e(413, "PHOTO_TOO_LARGE"), "photo")).toBe(
      "사진이 너무 커요. 한 장에 5MB까지 올릴 수 있어요.",
    );
    expect(errorMessage(e(415, "UNSUPPORTED_PHOTO"), "photo")).toBe(
      "JPEG, PNG, WebP 사진만 올릴 수 있어요.",
    );
    expect(errorMessage(e(409, "PHOTO_QUOTA_EXCEEDED"), "photo")).toBe(
      "이 여행의 사진 용량을 다 썼어요. 더 올릴 수 없어요.",
    );
    expect(errorMessage(e(409, "PHOTO_STORAGE_FULL"), "photo")).toBe(
      "서버의 사진 자리가 다 찼어요. 지금은 사진을 더 올릴 수 없어요.",
    );
    expect(errorMessage(e(403, "FORBIDDEN"), "photo")).toBe(
      "보기 권한으로는 사진을 올릴 수 없어요.",
    );
    // 502지만 API 서버는 살아 있다.
    expect(errorMessage(e(502, "STORAGE_UNAVAILABLE"), "photo")).toBe(
      "지금은 사진을 다룰 수 없어요. 잠시 뒤 다시 시도해 주세요.",
    );
  });

  it("가질 수 있는 여행 수를 다 채우면 지우라고 안내한다(결정 0053)", () => {
    expect(errorMessage(e(409, "TRIP_LIMIT_EXCEEDED"), "createTrip")).toBe(
      "가질 수 있는 여행 수를 다 채웠어요. 보관한 여행도 세요. 쓰지 않는 여행을 지우면 다시 만들 수 있어요.",
    );
  });

  it("초대 오류를 나눠 안내한다", () => {
    expect(errorMessage(e(404, "NOT_FOUND"), "invite")).toBe(
      "없는 초대 링크예요. 링크를 다시 확인해 주세요.",
    );
    expect(errorMessage(e(410, "INVITE_EXPIRED"), "invite")).toBe(
      "만료된 초대 링크예요. 만든 사람에게 새 링크를 받아 주세요.",
    );
    expect(errorMessage(e(409, "COLOR_TAKEN"), "join")).toBe(
      "그 색은 방금 다른 사람이 골랐어요. 다른 색을 골라 주세요.",
    );
    expect(errorMessage(e(409, "NO_COLOR_LEFT"), "join")).toBe(
      "자리가 다 찼어요. 전에 들어왔다면 내 이름을 골라 주세요.",
    );
  });

  it("서버가 꺼졌거나 5xx면 연결 안내다", () => {
    const down = "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
    expect(errorMessage(e(0, null))).toBe(down);
    expect(errorMessage(e(502, null))).toBe(down);
  });

  it("카카오가 답하지 않으면(502 KAKAO_UNAVAILABLE) 장소 검색 안내다", () => {
    expect(errorMessage(e(502, "KAKAO_UNAVAILABLE"), "trip")).toBe(
      "지금은 장소를 찾을 수 없어요. 잠시 뒤 다시 시도해 주세요.",
    );
  });

  it("호출 제한에 걸리면(429) 어디서든 기다리라고 한다(결정 0045)", () => {
    const wait = "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.";
    for (const context of ["general", "invite", "join", "photo"] as const) {
      expect(errorMessage(e(429, "TOO_MANY_REQUESTS"), context)).toBe(wait);
    }
  });

  it("입장에서 403은 만든 사람에게 카카오 로그인을 안내한다", () => {
    expect(errorMessage(e(403, "FORBIDDEN"), "join")).toBe(
      "만든 사람은 카카오로 로그인해서 들어와요.",
    );
    expect(errorMessage(e(403, "FORBIDDEN"), "trip")).toBe(
      "이 여행에 들어갈 수 없어요.",
    );
  });

  it("여행에서 404는 없는 여행이다", () => {
    expect(errorMessage(e(404, "NOT_FOUND"), "trip")).toBe("없는 여행이에요.");
  });

  it("입력 오류는 입력 화면에서만 다시 확인하라고 한다", () => {
    expect(errorMessage(e(400, "VALIDATION"), "createTrip")).toBe(
      "입력한 내용을 다시 확인해 주세요.",
    );
  });

  it("모르는 오류는 일반 안내다", () => {
    expect(errorMessage(new Error("x"))).toBe(
      "문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.",
    );
    expect(errorMessage(e(418, "TEAPOT"))).toBe(
      "문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.",
    );
  });
});

describe("Retry-After", () => {
  const now = Date.parse("2026-12-16T00:00:00Z");
  it.each([
    ["12", 12],
    [" 0 ", 0],
    ["Wed, 16 Dec 2026 00:00:30 GMT", 30],
    ["Tue, 15 Dec 2026 00:00:00 GMT", 0],
    ["곧", null],
    ["", null],
    [null, null],
  ])("%s를 %s초로 읽는다", (value, seconds) => {
    expect(readRetryAfter(value, now)).toBe(seconds);
  });

  it("실패 응답의 값을 오류에 담는다", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response("{}", { status: 429, headers: { "Retry-After": "7" } }),
      ),
    );
    await expect(apiRequest("GET", "/api/x")).rejects.toMatchObject({
      status: 429,
      retryAfter: 7,
    });
  });
});
