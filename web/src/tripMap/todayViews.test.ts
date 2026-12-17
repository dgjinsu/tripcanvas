import { describe, expect, it } from "vitest";
import type { Pin } from "../collab/pins";
import type { ScheduleInput } from "../trip/schedule";
import {
  kakaoRouteLink,
  msUntilNextSeoulDay,
  naverSearchLink,
  nextStopId,
  seoulDate,
  todayDayNumber,
  todayTimes,
} from "./todayViews";

const at = (iso: string) => Date.parse(iso);

describe("한국 날짜", () => {
  it("자정 직전과 직후를 한국 시각으로 나눈다", () => {
    expect(seoulDate(at("2027-03-14T23:59:59.999+09:00"))).toBe("2027-03-14");
    expect(seoulDate(at("2027-03-15T00:00:00+09:00"))).toBe("2027-03-15");
  });

  it("기기가 다른 시간대여도 한국 날짜다. UTC로는 아직 전날이다", () => {
    expect(seoulDate(at("2027-03-14T15:00:00Z"))).toBe("2027-03-15");
    expect(seoulDate(at("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
  });

  it("다음 자정까지 남은 시간은 늘 0보다 크다", () => {
    expect(msUntilNextSeoulDay(at("2027-03-14T23:59:59+09:00"))).toBe(1000);
    expect(msUntilNextSeoulDay(at("2027-03-15T00:00:00+09:00"))).toBe(
      86_400_000,
    );
  });
});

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

describe("오늘 동선의 시각 칸", () => {
  const input = (over: Partial<ScheduleInput>): ScheduleInput => ({
    start: null,
    fromLodging: false,
    fixed: [],
    stays: [],
    legs: over.stays?.map(() => null) ?? [],
    toLodging: false,
    endLeg: null,
    ...over,
  });
  const times = (over: Partial<ScheduleInput>) =>
    todayTimes(input(over), () => ({ kind: "unknown" }));

  it("적은 방문 시각은 숫자만, 계산한 시각은 도착이나 빨라도를 붙인다", () => {
    const { stops } = times({
      start: 600,
      fixed: [null, null, 1080],
      stays: [60, 30, 60],
    });
    expect(stops.map(({ time }) => time)).toEqual([
      { clock: "10:00", note: "도착", fixed: false, text: "10:00 도착" },
      {
        clock: "11:00",
        note: "빨라도",
        fixed: false,
        text: "빨라도 11:00 도착",
      },
      { clock: "18:00", note: null, fixed: true, text: "방문 시각 18:00" },
    ]);
    expect(stops.map(({ stay }) => stay)).toEqual([
      "1시간 · 11:00 출발",
      "30분 · 11:30 출발",
      "1시간 · 19:00 출발",
    ]);
  });

  it("다음 날 시각은 숫자 아래에 다음 날이라고 적는다", () => {
    const { lodging } = times({
      fixed: [1380],
      stays: [120],
      toLodging: true,
    });
    expect(lodging).toEqual({
      clock: "01:00",
      note: "다음 날 빨라도",
      fixed: false,
      text: "빨라도 다음 날 01:00 도착",
    });
  });

  it("숙소에서 나서는 시각을 적고, 늦으면 까닭을 준다", () => {
    const { leave, stops } = times({
      start: 600,
      fromLodging: true,
      fixed: [540],
      stays: [null],
    });
    expect(leave).toMatchObject({ clock: "10:00", note: "출발" });
    expect(stops[0]?.late).toContain("늦어요");
  });

  it("시각을 모르면 칸은 비고 머무는 시간만 적는다", () => {
    expect(times({ fixed: [null, null], stays: [60, null] })).toEqual({
      stops: [
        { time: null, stay: "1시간 머물러요", late: null },
        { time: null, stay: null, late: null },
      ],
      leave: null,
      lodging: null,
    });
  });
});
