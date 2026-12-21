// 이 기기에서 본 새 소식(결정 0067). localStorage에 소식의 짧은 표시만 적는다.
// 장소 이름은 적지 않는다(결정 0007). 여행 문서와 접속 상태에도 쓰지 않는다.
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { NewsEvent } from "./newsEvents";
import type { Store } from "./stores";

const SEEN_PREFIX = "tripcanvas.newsSeen.";

/** 적어 두는 표시의 수. 핀 300개, 댓글 1,000개, 다섯 사람의 표와 준비물 체크를 모두 봐도 남는다 */
export const NEWS_SEEN_MAX = 6000;

export function newsSeenKey(tripId: string): string {
  return SEEN_PREFIX + tripId;
}

export interface NewsSeen {
  keys: ReadonlySet<string>;
  /** 이 시각까지의 소식은 표시가 없어도 본 것이다. 상한을 넘겨 표시를 버린 적이 없으면 0이다 */
  until: number;
}

/** 값이 null이면 이 사람이 이 기기에서 이 여행을 처음 열었다 */
export interface NewsSeenStore extends Store<NewsSeen | null> {
  /**
   * 봤다고 적는다. 이미 본 것뿐이면 아무것도 하지 않는다. 처음이면 빈 목록이어도 적는다.
   * `all`은 지금 문서의 모든 소식이다. 최근 것부터여야 한다. 상한을 넘으면 무엇을 버릴지 정하는 데 쓴다.
   */
  mark: (seen: readonly NewsEvent[], all: readonly NewsEvent[]) => void;
}

/** 다른 참여자로 들어왔으면 그 사람은 처음이다 */
function parse(raw: string | null, meId: string): NewsSeen | null {
  if (raw === null) {
    return null;
  }
  try {
    const value = JSON.parse(raw) as Record<string, unknown> | null;
    if (value?.me !== meId || !Array.isArray(value.keys)) {
      return null;
    }
    return {
      keys: new Set(
        value.keys.filter((key): key is string => typeof key === "string"),
      ),
      until: typeof value.until === "number" ? value.until : 0,
    };
  } catch {
    return null;
  }
}

export function isSeen(event: NewsEvent, seen: NewsSeen): boolean {
  return (
    seen.keys.has(event.key) || (event.at !== null && event.at <= seen.until)
  );
}

/**
 * 상한을 넘으면 지금 문서에 없는 것과 가장 오래된 것부터 버린다.
 * 버린 것이 새 소식으로 되살아나지 않게 그 시각까지는 본 것으로 친다.
 */
function trim(seen: NewsSeen, all: readonly NewsEvent[]): NewsSeen {
  if (seen.keys.size <= NEWS_SEEN_MAX) {
    return seen;
  }
  const marked = all.filter((event) => seen.keys.has(event.key));
  // 시각을 모르는 것은 시각으로 거를 수 없어서 먼저 남긴다.
  const kept = [
    ...marked.filter((event) => event.at === null),
    ...marked.filter((event) => event.at !== null),
  ];
  const dropped = kept.splice(NEWS_SEEN_MAX);
  return {
    keys: new Set(kept.map((event) => event.key)),
    until: Math.max(seen.until, dropped[0]?.at ?? 0),
  };
}

/**
 * 본 소식 저장소. 시각이 아니라 소식마다 표시를 적는다. 끊긴 채 한 일은 앞선 시각으로 늦게 오기 때문이다.
 * 저장소를 쓸 수 없는 브라우저에서는 이 화면의 메모리에만 둔다. 같은 여행을 연 다른 탭이 고치면 따라 바뀐다.
 */
export function createNewsSeenStore(
  tripId: string,
  meId: string,
  // localStorage는 꺼내기만 해도 던질 수 있다.
  openStorage: () => KeyValueStorage = () => localStorage,
): NewsSeenStore {
  const key = newsSeenKey(tripId);
  const listeners = new Set<() => void>();
  let storable = true;

  const read = (): NewsSeen | null => {
    try {
      return parse(openStorage().getItem(key), meId);
    } catch {
      storable = false;
      return null;
    }
  };
  let seen = read();

  const change = (next: NewsSeen) => {
    seen = next;
    for (const listener of listeners) {
      listener();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (storable && event.key === key) {
      // 다른 탭이 여행을 지우면 값이 사라진다. 이 화면은 보던 대로 둔다.
      const next = read();
      if (next !== null) {
        change(next);
      }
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
    mark: (events, all) => {
      const now = seen;
      if (now !== null && events.every((event) => isSeen(event, now))) {
        return;
      }
      // 다른 탭이 방금 본 것을 덮지 않게 저장된 값에 더한다.
      const saved = storable ? read() : null;
      const next = trim(
        {
          keys: new Set([
            ...(saved?.keys ?? []),
            ...(now?.keys ?? []),
            ...events.map((event) => event.key),
          ]),
          until: Math.max(saved?.until ?? 0, now?.until ?? 0),
        },
        all,
      );
      if (storable) {
        try {
          openStorage().setItem(
            key,
            JSON.stringify({
              me: meId,
              until: next.until,
              keys: [...next.keys],
            }),
          );
        } catch {
          storable = false;
        }
      }
      change(next);
    },
  };
}
