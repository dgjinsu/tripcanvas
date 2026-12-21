import type { Place } from "../api/endpoints";
import {
  normalizePlaceQuery,
  PLACE_SEARCH_DEBOUNCE_MS,
  PLACE_SEARCH_MAX_PAGE,
} from "./placeSearch";
import type { Area, NearbySearch } from "./tripArea";

// 검색 입력칸의 상태. React 없이 쓰고, 화면은 useSyncExternalStore로 구독한다.

export type PlaceSearchStatus = "idle" | "ready" | "loading" | "done" | "error";

export interface PlaceSearchState {
  /**
   * idle: 입력이 비었다. ready: 검색을 눌러야 찾는 검색어를 적었다(결정 0096).
   * loading: 찾는 중. done: 찾았다. error: 실패했다.
   */
  status: PlaceSearchStatus;
  /**
   * `places`를 찾은 검색어. 입력이 비면 null이다. 입력칸의 지금 글과 다를 수 있다.
   */
  query: string | null;
  /**
   * 결과에서 장소를 골라 핀을 만들 때 `kakao.query`로 쓰는 말. 결과를 받기 전에는 null이다.
   * 여행 지역에서 가까운 순서로 찾았으면 `query` 앞에 지역이 붙는다(결정 0040).
   */
  pinQuery: string | null;
  /** 1쪽을 찾은 여행 지역. 다음 쪽도 이 지역으로 찾는다. 좌표 없이 찾았으면 null이다. */
  area: Area | null;
  /** 지금까지 받은 쪽의 장소를 이어 붙인 것. 같은 장소 id는 한 번만 있다. */
  places: Place[];
  /** 받은 마지막 쪽. 아직 없으면 0이다. */
  page: number;
  /** 더 받을 쪽이 없으면 true다. 3쪽까지만 받는다. */
  isEnd: boolean;
  /** 실패한 이유. 화면 글은 `errorMessage(error)`로 만든다. */
  error: unknown;
}

export interface PlaceSearchBox {
  getState(): PlaceSearchState;
  /** 상태가 바뀌면 부른다. 끄는 함수를 돌려준다. */
  subscribe(listener: () => void): () => void;
  /**
   * 입력칸의 글이 바뀌었다. 멈추고 300ms 뒤에 찾는다. 비면 바로 결과를 비운다.
   * 누를 때만 찾는 검색어(`manual`)면 찾지 않고 ready에 둔다.
   */
  setInput(text: string): void;
  /** 검색을 눌렀다. 기다리지 않고 지금 글로 바로 찾는다. 이미 찾았거나 찾는 중인 글이면 그대로 둔다. */
  submit(): void;
  /** 다음 쪽을 받아 이어 붙인다. 찾은 뒤에만 된다. */
  loadMore(): void;
  /** 실패한 요청을 다시 보낸다. */
  retry(): void;
  /** 화면을 닫는다. 기다리던 검색과 늦게 오는 응답을 버린다. */
  dispose(): void;
}

export const IDLE_SEARCH_STATE: PlaceSearchState = {
  status: "idle",
  query: null,
  pinQuery: null,
  area: null,
  places: [],
  page: 0,
  isEnd: false,
  error: null,
};

export interface PlaceSearchBoxOptions {
  debounceMs?: number;
  /**
   * 치는 대로 찾지 않고 검색을 누를 때만 찾을 검색어. 해외 여행의 한국어 검색이다(결정 0096).
   * 그 공급자는 자동 완성을 허락하지 않는다. 부를 때마다 읽는다.
   */
  manual?: (query: string) => boolean;
}

/**
 * 검색 입력칸 도우미.
 *
 * - 입력이 멈추고 300ms 뒤에 1쪽을 찾는다. `manual` 검색어는 검색을 누를 때만 찾는다.
 * - 새 검색을 시작하면 그 전 요청의 응답은 늦게 와도 버린다. 늦은 응답이 새 결과를 덮지 않는다.
 * - 입력이 비면 결과를 바로 비운다.
 * - 결과는 메모리에만 둔다(결정 0007).
 */
export function createPlaceSearchBox(
  search: NearbySearch,
  { debounceMs = PLACE_SEARCH_DEBOUNCE_MS, manual }: PlaceSearchBoxOptions = {},
): PlaceSearchBox {
  let state = IDLE_SEARCH_STATE;
  /** 입력칸의 지금 글을 다듬은 것. 비었으면 null이다. */
  let input: string | null = null;
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 마지막으로 보낸 요청의 번호. 이 번호가 아닌 응답은 버린다. */
  let latest = 0;
  let disposed = false;

  function emit(next: PlaceSearchState): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function cancelTimer(): void {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function request(query: string, page: number): void {
    const id = ++latest;
    if (page === 1) {
      emit({ ...IDLE_SEARCH_STATE, status: "loading", query });
    } else {
      emit({ ...state, status: "loading", error: null });
    }
    const pending =
      page === 1
        ? search.searchPlaces(query, page)
        : search.searchPlaces(query, page, state.area);
    pending.then(
      (result) => {
        if (id !== latest) {
          return;
        }
        const seen = new Set(state.places.map((place) => place.placeId));
        const added = result.places.filter((place) => {
          if (seen.has(place.placeId)) {
            return false;
          }
          seen.add(place.placeId);
          return true;
        });
        emit({
          status: "done",
          query,
          pinQuery: result.pinQuery ?? query,
          area: result.area ?? null,
          places: page === 1 ? added : [...state.places, ...added],
          page,
          isEnd: result.isEnd || page >= PLACE_SEARCH_MAX_PAGE,
          error: null,
        });
      },
      (error: unknown) => {
        if (id !== latest) {
          return;
        }
        emit({ ...state, status: "error", error });
      },
    );
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setInput(text) {
      if (disposed) {
        return;
      }
      cancelTimer();
      const query = normalizePlaceQuery(text);
      input = query;
      if (query === null) {
        latest++;
        if (state !== IDLE_SEARCH_STATE) {
          emit(IDLE_SEARCH_STATE);
        }
        return;
      }
      // 이미 찾았거나 찾는 중인 검색어다(뒤에 공백만 더한 경우 등).
      if (query === state.query && state.status !== "error") {
        return;
      }
      if (manual?.(query)) {
        // 늦게 오는 앞 검색의 응답은 버린다. 결과는 지금 글과 맞지 않아 비운다.
        latest++;
        emit({ ...IDLE_SEARCH_STATE, status: "ready", query });
        return;
      }
      timer = setTimeout(() => {
        timer = null;
        request(query, 1);
      }, debounceMs);
    },

    submit() {
      if (disposed || input === null) {
        return;
      }
      if (
        input === state.query &&
        (state.status === "loading" || state.status === "done")
      ) {
        return;
      }
      cancelTimer();
      request(input, 1);
    },

    loadMore() {
      if (disposed || state.status !== "done" || state.isEnd) {
        return;
      }
      if (state.query !== null) {
        request(state.query, state.page + 1);
      }
    },

    retry() {
      if (disposed || state.status !== "error" || state.query === null) {
        return;
      }
      cancelTimer();
      request(state.query, state.page + 1);
    },

    dispose() {
      disposed = true;
      cancelTimer();
      latest++;
      listeners.clear();
    },
  };
}
