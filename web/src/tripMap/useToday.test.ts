// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useToday } from "./useToday";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const now = () => Date.now();

it("켜 둔 채 한국 자정이 지날 때마다 날짜가 바뀐다", () => {
  vi.setSystemTime(Date.parse("2027-03-15T23:59:59+09:00"));
  const { result } = renderHook(() => useToday(now, "Asia/Seoul"));
  expect(result.current).toBe("2027-03-15");
  act(() => {
    vi.advanceTimersByTime(999);
  });
  expect(result.current).toBe("2027-03-15");
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current).toBe("2027-03-16");
  act(() => {
    vi.advanceTimersByTime(86_400_000);
  });
  expect(result.current).toBe("2027-03-17");
});

it("타이머가 멈춰 있었어도 화면으로 돌아오면 다시 본다", () => {
  vi.setSystemTime(Date.parse("2027-03-15T12:00:00+09:00"));
  const { result, unmount } = renderHook(() => useToday(now, "Asia/Seoul"));
  vi.setSystemTime(Date.parse("2027-03-17T08:00:00+09:00"));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(result.current).toBe("2027-03-17");
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

it("파리 여행은 파리의 자정에 바뀐다. 여름 시간이 시작하는 날은 23시간 뒤다", () => {
  // 2027-03-28은 02:00이 03:00이 되는 날이다.
  vi.setSystemTime(Date.parse("2027-03-28T00:00:00+01:00"));
  const { result } = renderHook(() => useToday(now, "Europe/Paris"));
  expect(result.current).toBe("2027-03-28");
  act(() => {
    vi.advanceTimersByTime(23 * 3_600_000 - 1);
  });
  expect(result.current).toBe("2027-03-28");
  act(() => {
    vi.advanceTimersByTime(1);
  });
  expect(result.current).toBe("2027-03-29");
});

it("시간대가 바뀌면 다시 센다", () => {
  // 한국 3월 15일 오전 10시는 뉴욕 3월 14일 밤이다.
  vi.setSystemTime(Date.parse("2027-03-15T10:00:00+09:00"));
  const { result, rerender } = renderHook(({ zone }) => useToday(now, zone), {
    initialProps: { zone: "Asia/Seoul" },
  });
  expect(result.current).toBe("2027-03-15");
  rerender({ zone: "America/New_York" });
  expect(result.current).toBe("2027-03-14");
  // 뉴욕 자정(한국 오후 1시)에 바뀐다.
  act(() => {
    vi.advanceTimersByTime(3 * 3_600_000);
  });
  expect(result.current).toBe("2027-03-15");
});
