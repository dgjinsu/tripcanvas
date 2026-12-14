import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { throttle } from "./throttle";

describe("throttle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const clock = () => Date.now();

  it("첫 값은 바로 보낸다. 시계가 0에서 시작해도 그렇다", () => {
    vi.setSystemTime(0);
    const fn = vi.fn();
    throttle(50, fn, clock)("a");
    expect(fn).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("구간 안의 값은 모아 구간 끝에 마지막 값 하나만 보낸다", () => {
    const fn = vi.fn();
    const send = throttle(50, fn, clock);
    send(1);
    vi.advanceTimersByTime(10);
    send(2);
    send(3);
    expect(fn.mock.calls).toEqual([[1]]);
    vi.advanceTimersByTime(39);
    expect(fn.mock.calls).toEqual([[1]]);
    vi.advanceTimersByTime(1);
    expect(fn.mock.calls).toEqual([[1], [3]]);
  });

  it("마우스 이벤트 초당 120번을 3초 보내면 초당 20번 이하로 보내고 마지막 값을 보낸다", () => {
    const fn = vi.fn();
    const send = throttle(1000 / 20, fn, clock);
    const times: number[] = [];
    fn.mockImplementation(() => times.push(Date.now()));
    for (let i = 0; i < 360; i += 1) {
      send(i);
      vi.advanceTimersByTime(1000 / 120);
    }
    vi.runAllTimers();
    expect(fn.mock.calls.length).toBeLessThanOrEqual(61);
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(55);
    expect(fn.mock.lastCall).toEqual([359]);
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(49);
    }
  });

  it("쉬었다 다시 부르면 다시 바로 보낸다", () => {
    const fn = vi.fn();
    const send = throttle(50, fn, clock);
    send("a");
    vi.advanceTimersByTime(200);
    send("b");
    expect(fn.mock.calls).toEqual([["a"], ["b"]]);
  });

  it("cancel은 기다리던 값을 버린다", () => {
    const fn = vi.fn();
    const send = throttle(50, fn, clock);
    send(1);
    send(2);
    send.cancel();
    vi.runAllTimers();
    expect(fn.mock.calls).toEqual([[1]]);
  });
});
