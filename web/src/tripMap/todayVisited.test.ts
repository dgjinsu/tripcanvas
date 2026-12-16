// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createVisitedStore, visitedKey } from "./todayVisited";

afterEach(() => localStorage.clear());

const saved = (tripId: string) => localStorage.getItem(visitedKey(tripId));

describe("다녀왔어요 저장소", () => {
  it("핀 id만 적고, 다시 누르면 지운다", () => {
    const store = createVisitedStore("t-1");
    const listener = vi.fn();
    store.subscribe(listener);

    store.toggle("a");
    store.toggle("b");
    expect(saved("t-1")).toBe('["a","b"]');
    store.toggle("a");
    expect(saved("t-1")).toBe('["b"]');
    expect([...store.getSnapshot()]).toEqual(["b"]);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("여행마다 따로 두고, 다시 열면 읽는다", () => {
    createVisitedStore("t-1").toggle("a");
    expect(createVisitedStore("t-1").getSnapshot().has("a")).toBe(true);
    expect(createVisitedStore("t-2").getSnapshot().size).toBe(0);
  });

  it("깨진 값은 빈 목록이고, 글이 아닌 값은 뺀다", () => {
    localStorage.setItem(visitedKey("t-1"), "{oops");
    expect(createVisitedStore("t-1").getSnapshot().size).toBe(0);
    localStorage.setItem(visitedKey("t-1"), '["a",1,null]');
    expect([...createVisitedStore("t-1").getSnapshot()]).toEqual(["a"]);
    localStorage.setItem(visitedKey("t-1"), '{"a":true}');
    expect(createVisitedStore("t-1").getSnapshot().size).toBe(0);
  });

  it("다른 탭이 고친 표시를 덮지 않고, 알림을 받으면 따라간다", () => {
    const store = createVisitedStore("t-1");
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    localStorage.setItem(visitedKey("t-1"), '["other"]');

    store.toggle("mine");
    expect(saved("t-1")).toBe('["other","mine"]');

    localStorage.setItem(visitedKey("t-1"), "[]");
    window.dispatchEvent(
      new StorageEvent("storage", { key: visitedKey("t-1") }),
    );
    expect(store.getSnapshot().size).toBe(0);

    listener.mockClear();
    stop();
    window.dispatchEvent(
      new StorageEvent("storage", { key: visitedKey("t-1") }),
    );
    expect(listener).not.toHaveBeenCalled();
  });

  it("저장할 수 없으면 이 화면의 메모리에만 둔다", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    };
    const blocked = () => {
      throw new DOMException("denied", "SecurityError");
    };
    for (const open of [() => full, blocked]) {
      const store = createVisitedStore("t-1", open);
      store.toggle("a");
      store.toggle("b");
      expect([...store.getSnapshot()]).toEqual(["a", "b"]);
    }
  });
});
