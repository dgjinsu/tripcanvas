import { describe, expect, it } from "vitest";
import type { Pin } from "../collab/pins";
import {
  kakaoRouteLink,
  naverSearchLink,
  nextStopId,
  todayDayNumber,
} from "./todayViews";

describe("todayDayNumber", () => {
  const day = (today: string) =>
    todayDayNumber("2027-03-14", "2027-03-16", today);

  it("첫날, 가운데, 마지막 날", () => {
    expect(day("2027-03-14")).toBe(1);
    expect(day("2027-03-15")).toBe(2);
    expect(day("2027-03-16")).toBe(3);
  });

  it("여행 전날과 다음 날은 null이다", () => {
    expect(day("2027-03-13")).toBeNull();
    expect(day("2027-03-17")).toBeNull();
  });

  it("하루 여행은 그날만 Day 1이다", () => {
    const one = (today: string) =>
      todayDayNumber("2027-03-14", "2027-03-14", today);
    expect(one("2027-03-14")).toBe(1);
    expect(one("2027-03-13")).toBeNull();
    expect(one("2027-03-15")).toBeNull();
  });
});

describe("nextStopId", () => {
  it("표시하지 않은 첫 장소다. 뒤를 먼저 다녀와도 앞이 다음이다", () => {
    expect(nextStopId(["a", "b", "c"], new Set())).toBe("a");
    expect(nextStopId(["a", "b", "c"], new Set(["a"]))).toBe("b");
    expect(nextStopId(["a", "b", "c"], new Set(["b"]))).toBe("a");
  });

  it("모두 다녀왔거나 빈 날이면 null이다", () => {
    expect(nextStopId(["a"], new Set(["a", "gone"]))).toBeNull();
    expect(nextStopId([], new Set())).toBeNull();
  });
});

const base = {
  id: "p1",
  category: "sight",
  createdBy: null,
  createdAt: null,
} as const;
const kakao = (name?: string): Pin => ({
  ...base,
  ...(name ? { name } : {}),
  kind: "kakao",
  kakao: { placeId: "26338954", query: "부산 바다 카페" },
});
const dropped = (
  name: string | undefined,
  position: { lat: number; lng: number } | null,
): Pin => ({
  ...base,
  ...(name ? { name } : {}),
  kind: "dropped",
  position,
});

describe("길찾기 링크", () => {
  it("카카오 핀은 장소 id만 쓴다", () => {
    expect(kakaoRouteLink(kakao("우리끼리 이름"))).toBe(
      "https://map.kakao.com/link/to/26338954",
    );
  });

  it("직접 핀은 이름과 찍은 좌표를 쓴다. 이름의 쉼표와 특수 문자를 막는다", () => {
    expect(
      kakaoRouteLink(dropped("바다, 앞/뒤?", { lat: 35.15, lng: 129.11 })),
    ).toBe(
      `https://map.kakao.com/link/to/${encodeURIComponent("바다  앞/뒤?")},35.15,129.11`,
    );
  });

  it("이름 없는 직접 핀도 좌표로 길을 찾는다. 좌표가 없으면 null이다", () => {
    expect(kakaoRouteLink(dropped(undefined, { lat: 35, lng: 129 }))).toBe(
      `https://map.kakao.com/link/to/${encodeURIComponent("이름 없는 장소")},35,129`,
    );
    expect(kakaoRouteLink(dropped("숨은 곳", null))).toBeNull();
  });

  it("네이버에는 사람이 쓴 이름이나 검색어만 넘긴다", () => {
    expect(naverSearchLink(kakao())).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent("부산 바다 카페")}`,
    );
    expect(naverSearchLink(kakao("민지 추천 카페"))).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent("민지 추천 카페")}`,
    );
    expect(naverSearchLink(dropped("바다 앞", { lat: 35, lng: 129 }))).toBe(
      `https://map.naver.com/p/search/${encodeURIComponent("바다 앞")}`,
    );
    expect(
      naverSearchLink(dropped(undefined, { lat: 35, lng: 129 })),
    ).toBeNull();
  });
});
