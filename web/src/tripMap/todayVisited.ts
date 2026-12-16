// 오늘 모드의 "다녀왔어요" 표시(결정 0049). 이 기기의 localStorage에 핀 id만 적는다.
// 여행 문서와 접속 상태에는 쓰지 않는다. 다른 사람에게 보이지 않는다.
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { Store } from "./stores";

const VISITED_PREFIX = "tripcanvas.visited.";

export function visitedKey(tripId: string): string {
  return VISITED_PREFIX + tripId;
}

export interface VisitedStore extends Store<ReadonlySet<string>> {
  /** 표시하거나 취소한다 */
  toggle: (pinId: string) => void;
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
 * 다녀온 핀 id 저장소. 저장소를 쓸 수 없는 브라우저(사생활 보호 설정, 꽉 찬 저장소)에서는
 * 이 화면의 메모리에만 둔다. 같은 여행을 연 다른 탭이 고치면 따라 바뀐다.
 */
export function createVisitedStore(
  tripId: string,
  // localStorage는 꺼내기만 해도 던질 수 있다.
  openStorage: () => KeyValueStorage = () => localStorage,
): VisitedStore {
  const key = visitedKey(tripId);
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
  let visited = read();

  const change = (next: ReadonlySet<string>) => {
    visited = next;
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
    getSnapshot: () => visited,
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
    toggle: (pinId) => {
      // 다른 탭이 방금 고친 표시를 덮지 않게 저장된 값에서 시작한다.
      const next = new Set(storable ? read() : visited);
      // 무엇을 할지는 사람이 본 화면을 따른다.
      if (visited.has(pinId)) {
        next.delete(pinId);
      } else {
        next.add(pinId);
      }
      if (storable) {
        try {
          openStorage().setItem(key, JSON.stringify([...next]));
        } catch {
          storable = false;
        }
      }
      change(next);
    },
  };
}
