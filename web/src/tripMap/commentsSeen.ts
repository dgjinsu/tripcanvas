// 이 기기에서 읽은 댓글(결정 0059). localStorage에 댓글 id만 적는다.
// 여행 문서와 접속 상태에는 쓰지 않는다. 다른 사람에게 보이지 않는다.
import type { KeyValueStorage } from "../auth/tokenStorage";
import { TRIP_COMMENTS_MAX, type PinComment } from "../collab/comments";
import type { Store } from "./stores";

const SEEN_PREFIX = "tripcanvas.commentsSeen.";

/** 지운 댓글의 id가 끝없이 쌓이지 않게 나중에 읽은 것만 남긴다. 살아 있는 댓글 수의 상한보다 넉넉하다 */
export const SEEN_MAX = TRIP_COMMENTS_MAX * 2;

export function commentsSeenKey(tripId: string): string {
  return SEEN_PREFIX + tripId;
}

export interface CommentsSeenStore extends Store<ReadonlySet<string>> {
  /** 댓글을 읽었다고 적는다. 이미 읽은 것뿐이면 아무것도 하지 않는다 */
  mark: (ids: readonly string[]) => void;
}

function parseIds(raw: string | null): ReadonlySet<string> {
  if (raw === null) {
    return new Set();
  }
  try {
    const value: unknown = JSON.parse(raw);
    return new Set(
      Array.isArray(value)
        ? value.filter((id): id is string => typeof id === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * 읽은 댓글 id 저장소. 시각이 아니라 id로 적는다. 끊긴 채 쓴 댓글은 앞선 시각으로 늦게 오기 때문이다.
 * 저장소를 쓸 수 없는 브라우저에서는 이 화면의 메모리에만 둔다. 같은 여행을 연 다른 탭이 고치면 따라 바뀐다.
 */
export function createCommentsSeenStore(
  tripId: string,
  // localStorage는 꺼내기만 해도 던질 수 있다.
  openStorage: () => KeyValueStorage = () => localStorage,
): CommentsSeenStore {
  const key = commentsSeenKey(tripId);
  const listeners = new Set<() => void>();
  let storable = true;

  const read = (): ReadonlySet<string> => {
    try {
      return parseIds(openStorage().getItem(key));
    } catch {
      storable = false;
      return new Set();
    }
  };
  let seen = read();

  const change = (next: ReadonlySet<string>) => {
    seen = next;
    for (const listener of listeners) {
      listener();
    }
  };
  const onStorage = (event: StorageEvent) => {
    // 모두 지우면 key가 null이다.
    if (storable && (event.key === key || event.key === null)) {
      change(read());
    }
  };

  return {
    getSnapshot: () => seen,
    subscribe: (listener) => {
      if (listeners.size === 0 && typeof window !== "undefined") {
        window.addEventListener("storage", onStorage);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && typeof window !== "undefined") {
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    mark: (ids) => {
      if (ids.every((id) => seen.has(id))) {
        return;
      }
      // 다른 탭이 방금 읽은 것을 덮지 않게 저장된 값에 더한다.
      const next = new Set(storable ? [...read(), ...seen] : seen);
      for (const id of ids) {
        next.delete(id);
        next.add(id);
      }
      const kept = [...next].slice(-SEEN_MAX);
      if (storable) {
        try {
          openStorage().setItem(key, JSON.stringify(kept));
        } catch {
          storable = false;
        }
      }
      change(new Set(kept));
    },
  };
}

/** 한 핀의 댓글 수와 안 읽은 댓글이 있는지 */
export interface CommentCount {
  count: number;
  unread: boolean;
}

export const NO_COMMENTS: CommentCount = { count: 0, unread: false };

/** 남이 썼고 이 기기에서 읽지 않은 댓글 */
export function isUnread(
  comment: PinComment,
  seen: ReadonlySet<string>,
  meId: string,
): boolean {
  return comment.by !== meId && !seen.has(comment.id);
}

/** 핀 id → 댓글 수. 댓글이 없는 핀은 키가 없다 */
export function countComments(
  comments: ReadonlyMap<string, readonly PinComment[]>,
  seen: ReadonlySet<string>,
  meId: string,
): Map<string, CommentCount> {
  return new Map(
    [...comments].map(([pinId, list]) => [
      pinId,
      {
        count: list.length,
        unread: list.some((comment) => isUnread(comment, seen, meId)),
      },
    ]),
  );
}

/** 쓰다 만 댓글. 카드를 닫았다 열어도 남게 화면 메모리에만 둔다. 핀 id가 키다 */
export interface CommentDrafts {
  get: (pinId: string) => string;
  set: (pinId: string, text: string) => void;
}

export function createCommentDrafts(): CommentDrafts {
  const drafts = new Map<string, string>();
  return {
    get: (pinId) => drafts.get(pinId) ?? "",
    set: (pinId, text) => {
      if (text === "") {
        drafts.delete(pinId);
      } else {
        drafts.set(pinId, text);
      }
    },
  };
}
