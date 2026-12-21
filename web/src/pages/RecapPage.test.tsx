// @vitest-environment jsdom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicRecap } from "../api/endpoints";
import { fakeFetch, problem } from "../test/helpers";
import { renderApp } from "../test/renderApp";

// 링크로 여는 여행 기록(결정 0082). 로그인하지 않고, 저장된 요약만 읽는다.

const drawn: unknown[] = [];
let mapFails = false;
vi.mock("../map/kakaoRecapMap", () => ({
  drawRecapMap: (_container: HTMLElement, lines: unknown) => {
    drawn.push(lines);
    return mapFails
      ? Promise.reject(new Error("지도를 받지 못했다"))
      : Promise.resolve(() => undefined);
  },
}));
vi.mock("../map/loadWorldRecapMap", () => ({
  drawWorldRecap: () => Promise.resolve(() => undefined),
}));
vi.mock("../realtime/tripConnection", () => ({
  connectTrip: () => {
    throw new Error("기록 페이지는 실시간 서버에 잇지 않는다");
  },
  connectPage: () => {
    throw new Error("기록 페이지는 실시간 서버에 잇지 않는다");
  },
}));

const TOKEN = "A".repeat(20) + "_-" + "b".repeat(21);
const PHOTO = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

const recap: PublicRecap = {
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
  updatedAt: "2027-03-20T01:00:00Z",
  people: ["진수", "민지"],
  days: [
    {
      number: 1,
      stops: [
        {
          name: "해운대 바다",
          kakaoPlaceId: null,
          lat: 35.1587,
          lng: 129.1604,
          visit: "10:30",
          memo: "<img src=x onerror=alert(1)>",
          photoIds: [PHOTO],
        },
        {
          name: "돼지국밥 골목",
          kakaoPlaceId: "123",
          lat: null,
          lng: null,
          visit: null,
          memo: null,
          photoIds: [],
        },
      ],
      night: { name: "파도호텔", kakaoPlaceId: "77", lat: null, lng: null },
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  drawn.length = 0;
  mapFails = false;
  document.head
    .querySelectorAll("meta[name=robots], meta[name=referrer]")
    .forEach((meta) => meta.remove());
});

describe("RecapPage", () => {
  it("로그인 없이 요약 하나만 받아 그린다. 검색 엔진에 올리지 않는다", async () => {
    const api = fakeFetch({
      [`GET /api/recaps/${TOKEN}`]: { status: 200, body: recap },
    });
    vi.stubGlobal("fetch", api.fetch);
    renderApp(`/recap/${TOKEN}`);

    expect(
      await screen.findByRole("heading", { level: 1, name: "부산 2박 3일" }),
    ).toBeTruthy();
    expect(screen.getByText("함께 간 사람: 진수, 민지")).toBeTruthy();
    expect(screen.getByText("10:30")).toBeTruthy();
    expect(screen.queryByText(/현지 시각/)).toBeNull();
    // 메모는 글로만 그린다
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
    expect(document.querySelector("img[src=x]")).toBeNull();
    const photo = screen.getByRole("img", { name: "해운대 바다 사진 1" });
    expect(photo.getAttribute("src")).toBe(
      `/api/recaps/${TOKEN}/photos/${PHOTO}`,
    );
    expect(
      screen.getByRole("link", { name: /돼지국밥 골목/ }).getAttribute("href"),
    ).toBe("https://place.map.kakao.com/123");
    expect(screen.getByText(/묵은 곳/)).toBeTruthy();

    expect(api.calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET /api/recaps/${TOKEN}`,
    ]);
    expect(api.calls[0]!.headers).not.toHaveProperty("Authorization");
    expect(
      document.head.querySelector("meta[name=robots]")?.getAttribute("content"),
    ).toBe("noindex, nofollow, noarchive");
    expect(
      document.head
        .querySelector("meta[name=referrer]")
        ?.getAttribute("content"),
    ).toBe("strict-origin");
    // 제목은 받은 기록을 그린 뒤의 useEffect가 바꾼다. 부하가 걸리면 제목보다 머리글이 먼저 보인다.
    await waitFor(() =>
      expect(document.title).toBe("부산 2박 3일 · 여행 기록"),
    );
    // 지도에는 찍은 좌표가 있는 곳만 그린다
    expect(drawn).toEqual([
      [
        {
          day: 1,
          color: "#2563EB",
          points: [{ lat: 35.1587, lng: 129.1604, label: "1" }],
        },
      ],
    ]);
  });

  it("해외 여행의 시각은 현지 시각이라고 적는다(결정 0095)", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        [`GET /api/recaps/${TOKEN}`]: {
          status: 200,
          body: { ...recap, region: "Paris", country: "FR" },
        },
      }).fetch,
    );
    renderApp(`/recap/${TOKEN}`);

    expect(await screen.findByText("10:30")).toBeTruthy();
    expect(
      screen.getByText("시각은 모두 여행지의 현지 시각이에요."),
    ).toBeTruthy();
  });

  it("지도를 받지 못하면 지도 설명도 숨기고 목록만 보여 준다", async () => {
    mapFails = true;
    vi.stubGlobal(
      "fetch",
      fakeFetch({ [`GET /api/recaps/${TOKEN}`]: { status: 200, body: recap } })
        .fetch,
    );
    renderApp(`/recap/${TOKEN}`);

    expect(await screen.findByText("해운대 바다")).toBeTruthy();
    await waitFor(() =>
      expect(screen.queryByRole("img", { name: /이은 지도/ })).toBeNull(),
    );
    expect(screen.queryByText(/직접 찍은 곳만/)).toBeNull();
  });

  it("링크를 껐거나 없는 기록이면 열 수 없다고 알린다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({ [`GET /api/recaps/${TOKEN}`]: problem(404, "NOT_FOUND") })
        .fetch,
    );
    renderApp(`/recap/${TOKEN}`);

    expect(await screen.findByText("열 수 없는 기록이에요")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "견본 여행 둘러보기" }),
    ).toBeTruthy();
  });

  it("많이 열면 조금 뒤에 다시 열라고 알린다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        [`GET /api/recaps/${TOKEN}`]: problem(429, "TOO_MANY_REQUESTS"),
      }).fetch,
    );
    renderApp(`/recap/${TOKEN}`);

    expect(await screen.findByText(/조금 뒤에 다시 열어 주세요/)).toBeTruthy();
  });
});
