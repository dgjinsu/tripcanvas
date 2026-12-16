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
  const { result } = renderHook(() => useToday(now));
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
  const { result, unmount } = renderHook(() => useToday(now));
  vi.setSystemTime(Date.parse("2027-03-17T08:00:00+09:00"));
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(result.current).toBe("2027-03-17");
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
