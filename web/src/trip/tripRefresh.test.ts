import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTripRefresher } from "./tripRefresh";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("여행 다시 받기", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("잦은 요청을 2초에 한 번으로 묶고, 묶인 요청은 끝에 한 번 받는다", async () => {
    const load = vi.fn(() => Promise.resolve("v"));
    const apply = vi.fn();
    const refresher = createTripRefresher({ load, apply });
    refresher.request();
    refresher.request();
    refresher.request();
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(apply).toHaveBeenCalledTimes(2);
    refresher.dispose();
  });

  it("늦게 온 옛 응답은 버린다", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const load = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const apply = vi.fn();
    const refresher = createTripRefresher({ load, apply, minGapMs: 0 });
    refresher.request();
    refresher.request();
    second.resolve("new");
    await vi.advanceTimersByTimeAsync(0);
    first.resolve("old");
    await vi.advanceTimersByTimeAsync(0);
    expect(apply.mock.calls).toEqual([["new"]]);
  });

  it("저장한 결과를 쓰면 그 전에 보낸 요청의 응답과 오류를 버린다", async () => {
    const pending = deferred<string>();
    const failing = deferred<string>();
    const load = vi
      .fn<() => Promise<string>>()
      .mockReturnValueOnce(pending.promise)
      .mockReturnValueOnce(failing.promise);
    const apply = vi.fn();
    const onError = vi.fn();
    const refresher = createTripRefresher({
      load,
      apply,
      onError,
      minGapMs: 0,
    });
    refresher.request();
    refresher.saved("mine");
    pending.resolve("before-save");
    await vi.advanceTimersByTimeAsync(0);
    expect(apply.mock.calls).toEqual([["mine"]]);

    refresher.request();
    refresher.saved("mine-2");
    failing.reject(new Error("x"));
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).not.toHaveBeenCalled();
  });

  it("치운 뒤에는 받지도 쓰지도 않는다", async () => {
    const load = vi.fn(() => Promise.resolve("v"));
    const apply = vi.fn();
    const refresher = createTripRefresher({ load, apply });
    refresher.request();
    refresher.request();
    refresher.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(apply).not.toHaveBeenCalled();
  });
});
