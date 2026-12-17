// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewsEvent } from "./newsEvents";
import {
  createNewsSeenStore,
  isSeen,
  NEWS_SEEN_MAX,
  newsSeenKey,
} from "./newsSeen";

afterEach(() => localStorage.clear());

const event = (key: string, at: number | null = 1): NewsEvent => ({
  key,
  kind: "vote",
  by: "p-junho",
  at,
  pinId: "pin",
  text: "국제시장",
});
const saved = () => localStorage.getItem(newsSeenKey("t-1"));
const open = (meId = "p-me") => createNewsSeenStore("t-1", meId);
const mark = (store: ReturnType<typeof open>, ...events: NewsEvent[]) =>
  store.mark(events, events);

describe("본 소식 저장소", () => {
  it("처음이면 null이고, 소식이 없어도 기준을 적는다", () => {
    const store = open();
    expect(store.getSnapshot()).toBeNull();
    mark(store);
    expect(store.getSnapshot()?.keys.size).toBe(0);
    expect(open().getSnapshot()).not.toBeNull();
  });

  it("표시만 적고 글과 이름은 적지 않는다. 이미 본 것뿐이면 알리지 않는다", () => {
    const store = open();
    const listener = vi.fn();
    store.subscribe(listener);
    mark(store, event("a"), event("b"));
    mark(store, event("b"));
    expect(saved()).toBe('{"me":"p-me","until":0,"keys":["a","b"]}');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("깨진 값이나 다른 참여자가 본 것이면 처음으로 친다", () => {
    for (const raw of ["{oops", "null", "[]", '{"me":"p-me"}']) {
      localStorage.setItem(newsSeenKey("t-1"), raw);
      expect(open().getSnapshot()).toBeNull();
    }
    mark(open("p-other"), event("a"));
    expect(open().getSnapshot()).toBeNull();
  });

  it("다른 탭이 본 것을 덮지 않고 따라간다. 다른 탭이 여행을 지우면 보던 대로 둔다", () => {
    const store = open();
    store.subscribe(() => undefined);
    mark(store, event("mine"));
    mark(open(), event("other"));
    mark(store, event("more"));
    expect([...store.getSnapshot()!.keys].sort()).toEqual([
      "mine",
      "more",
      "other",
    ]);

    mark(open(), event("later"));
    const changed = () =>
      window.dispatchEvent(
        new StorageEvent("storage", { key: newsSeenKey("t-1") }),
      );
    changed();
    expect(store.getSnapshot()?.keys.has("later")).toBe(true);
    localStorage.clear();
    changed();
    expect(store.getSnapshot()?.keys.has("later")).toBe(true);
    expect(saved()).toBeNull();
  });

  it("상한을 넘으면 오래된 표시를 버리고, 버린 것은 시각으로 본 것이 된다", () => {
    const store = open();
    mark(store, event("gone", 999_999));
    // 최근 것부터. 맨 뒤 하나는 시각을 모른다.
    const all = [
      ...Array.from({ length: NEWS_SEEN_MAX + 10 }, (_, i) =>
        event(`e${i}`, 100_000 - i),
      ),
      event("unknown", null),
    ];
    store.mark(all, all);
    const seen = store.getSnapshot()!;
    expect(seen.keys.size).toBe(NEWS_SEEN_MAX);
    expect(all.every((e) => isSeen(e, seen))).toBe(true);
    expect([seen.keys.has("unknown"), seen.keys.has("gone")]).toEqual([
      true,
      false,
    ]);
    // 버리지 않은 때의 일은 늦게 와도 새 소식이다.
    expect(isSeen(event("late", seen.until + 1), seen)).toBe(false);
    expect(open().getSnapshot()).toEqual(seen);
    expect(saved()!.length).toBeLessThan(100_000);
  });

  it("저장할 수 없으면 이 화면의 메모리에만 둔다", () => {
    const store = createNewsSeenStore("t-1", "p-me", () => {
      throw new DOMException("denied", "SecurityError");
    });
    mark(store, event("a"));
    mark(store, event("b"));
    expect([...store.getSnapshot()!.keys]).toEqual(["a", "b"]);
  });
});
