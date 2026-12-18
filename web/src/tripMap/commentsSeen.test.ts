// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PinComment } from "../collab/comments";
import {
  commentsSeenKey,
  countComments,
  createCommentDrafts,
  createCommentsSeenStore,
  SEEN_MAX,
} from "./commentsSeen";

afterEach(() => localStorage.clear());

const saved = (tripId: string) => localStorage.getItem(commentsSeenKey(tripId));

describe("읽은 댓글 저장소", () => {
  it("댓글 id만 적고, 이미 읽은 것뿐이면 알리지 않는다", () => {
    const store = createCommentsSeenStore("t-1");
    const listener = vi.fn();
    store.subscribe(listener);
    store.mark(["a", "b"]);
    store.mark(["b"]);
    store.mark([]);
    expect(saved("t-1")).toBe('["a","b"]');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(createCommentsSeenStore("t-1").getSnapshot().has("a")).toBe(true);
    expect(createCommentsSeenStore("t-2").getSnapshot().size).toBe(0);
  });

  it("깨진 값은 빈 목록이다", () => {
    localStorage.setItem(commentsSeenKey("t-1"), "{oops");
    expect(createCommentsSeenStore("t-1").getSnapshot().size).toBe(0);
  });

  it("다른 탭이 읽은 것을 덮지 않고, 알림을 받으면 따라간다", () => {
    const store = createCommentsSeenStore("t-1");
    store.subscribe(() => undefined);
    localStorage.setItem(commentsSeenKey("t-1"), '["other"]');
    store.mark(["mine"]);
    expect(saved("t-1")).toBe('["other","mine"]');

    localStorage.setItem(commentsSeenKey("t-1"), '["other","mine","more"]');
    window.dispatchEvent(
      new StorageEvent("storage", { key: commentsSeenKey("t-1") }),
    );
    expect(store.getSnapshot().has("more")).toBe(true);
  });

  it("끝없이 쌓이지 않게 나중에 읽은 것만 남긴다", () => {
    const store = createCommentsSeenStore("t-1");
    store.mark(Array.from({ length: SEEN_MAX }, (_, i) => `c${i}`));
    store.mark(["c0", "new"]);
    const seen = store.getSnapshot();
    expect(seen.size).toBe(SEEN_MAX);
    expect([seen.has("c0"), seen.has("new"), seen.has("c1")]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("저장할 수 없으면 이 화면의 메모리에만 둔다", () => {
    const store = createCommentsSeenStore("t-1", () => {
      throw new DOMException("denied", "SecurityError");
    });
    store.mark(["a"]);
    store.mark(["b"]);
    expect([...store.getSnapshot()]).toEqual(["a", "b"]);
  });
});

describe("댓글 수", () => {
  const comment = (id: string, by: string | null): PinComment => ({
    id,
    pinId: "p1",
    by,
    at: 1,
    text: "말",
    mentions: [],
  });

  it("남이 썼고 읽지 않은 댓글이 있으면 안 읽음이다. 내 댓글은 세지 않는다", () => {
    const comments = new Map([
      ["p1", [comment("a", "me"), comment("b", "you")]],
      ["p2", [comment("c", "me")]],
      ["p3", [comment("d", null)]],
    ]);
    expect([...countComments(comments, new Set(), "me")]).toEqual([
      ["p1", { count: 2, unread: true }],
      ["p2", { count: 1, unread: false }],
      ["p3", { count: 1, unread: true }],
    ]);
    expect(
      countComments(comments, new Set(["b", "d"]), "me").get("p1"),
    ).toEqual({ count: 2, unread: false });
  });

  it("쓰다 만 글은 핀마다 따로 둔다", () => {
    const drafts = createCommentDrafts();
    drafts.set("p1", "쓰다 만");
    expect([drafts.get("p1"), drafts.get("p2")]).toEqual(["쓰다 만", ""]);
    drafts.set("p1", "");
    expect(drafts.get("p1")).toBe("");
  });
});
