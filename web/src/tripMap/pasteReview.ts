import type { PastedCandidate, Place } from "../api/endpoints";
import type { CandidateResult } from "../collab/candidates";
import { isWebUrl, type Category, type NewPin } from "../collab/pins";
import type { LatLng } from "../geo/latLng";
import { createLimiter } from "../places/placeResolver";
import {
  normalizePlaceQuery,
  PLACE_SEARCH_MAX_PAGE,
  type PlaceSearch,
} from "../places/placeSearch";
import { pasteProblem } from "../places/pastedText";

// 붙여넣기로 후보 모으기(F-11)의 확인 단계. React 없이 쓰고 화면은 useSyncExternalStore로 구독한다.
//
// 1. 붙여 넣은 글을 서버에 보내 줄마다 후보를 받는다(링크는 제목·사진을 읽어 온다).
// 2. 줄마다 장소 이름이나 링크 제목으로 장소를 찾는다. 하나면 바로 고르고, 여럿이면 사람이 고르고,
//    없으면 다른 말로 찾거나 지도에서 직접 찍는다.
// 3. 고른 줄을 핀으로 넣는다. 핀에는 장소 id와 찾은 검색어, 원본 링크, 사진 주소만 남는다(결정 0007, 0024).
//
// 찾은 장소(이름, 위치)는 이 객체의 메모리에만 있다. 문서나 브라우저 저장소에 쓰지 않는다(결정 0007).

/** 한 줄의 장소 찾기 상태 */
export type RowFind =
  /** 찾을 말이 없다. 링크를 못 읽었거나 제목이 없거나 카카오맵 링크다. 사람이 장소 이름을 적는다 */
  | { type: "needsQuery" }
  | { type: "searching" }
  /** 찾았다. 결과가 하나면 이미 골랐다 */
  | { type: "found"; places: Place[] }
  /** 못 찾았다. 카카오맵 링크면 그 이름으로 링크의 장소가 나오지 않았다 */
  | { type: "none" }
  | { type: "error"; error: unknown };

export interface PasteRow {
  key: string;
  candidate: PastedCandidate;
  /** 찾기 입력칸의 글. 사람이 고칠 수 있다 */
  query: string;
  /** 지금 `find`를 낸 검색어. 카카오 핀의 `kakao.query`가 된다. 다시 찾을 때 같은 장소가 나와야 해서다 */
  searched: string | null;
  find: RowFind;
  /** 고른 카카오 장소 */
  chosen: Place | null;
  /** 지도에서 직접 찍은 자리. 있으면 직접 핀으로 넣는다 */
  spot: LatLng | null;
  /** 넣을 줄로 체크했다 */
  include: boolean;
  category: Category;
  /** 넣은 뒤의 결과. 있으면 다시 넣지 않는다 */
  result: CandidateResult | null;
}

export type PastePhase = "input" | "loading" | "review";

export interface PasteState {
  phase: PastePhase;
  /** 미리보기 요청이 실패한 이유 */
  error: unknown;
  rows: readonly PasteRow[];
  /** 지도에서 자리를 찍고 있는 줄 */
  placingKey: string | null;
}

export const INITIAL_PASTE_STATE: PasteState = {
  phase: "input",
  error: null,
  rows: [],
  placingKey: null,
};

export interface PasteReview {
  // 화면이 useSyncExternalStore에 떼어 넘기므로 메서드가 아니라 함수 속성이다.
  getState: () => PasteState;
  subscribe: (listener: () => void) => () => void;
  /**
   * 붙여 넣은 글을 보낸다. 화면이 pasteProblem으로 먼저 막는다. 막힐 글이면 아무것도 하지 않는다.
   * `category`는 줄마다 처음 고를 카테고리다. 숙소 비교에서 붙여 넣으면 숙소다(F-13). 기본은 기타다.
   */
  submit(text: string, category?: Category): void;
  /** 처음 입력으로 돌아간다. 찾는 중인 응답은 버린다 */
  reset(): void;
  setQuery(key: string, query: string): void;
  /** 입력칸의 글로 다시 찾는다 */
  search(key: string): void;
  choose(key: string, placeId: string): void;
  setInclude(key: string, include: boolean): void;
  setCategory(key: string, category: Category): void;
  /** 이 줄의 자리를 지도에서 찍기 시작한다. null이면 그만둔다 */
  startPlacing(key: string | null): void;
  /** 찍고 있던 줄의 자리를 정한다. 찍고 있던 줄이 없으면 false다 */
  placeAt(latlng: LatLng): boolean;
  /** 넣은 결과를 줄에 적는다. `keys`와 `results`는 같은 순서다 */
  markAdded(keys: readonly string[], results: readonly CandidateResult[]): void;
}

export interface PasteReviewDeps {
  preview(text: string): Promise<PastedCandidate[]>;
  search: Pick<PlaceSearch, "searchPlaces">;
}

/** 넣을 수 있는 줄: 아직 넣지 않았고 장소를 골랐거나 자리를 찍었다 */
export function isRowReady(row: PasteRow): boolean {
  return row.result === null && (row.chosen !== null || row.spot !== null);
}

/** 처음 찾을 말. 이름 줄은 이름, 읽은 링크는 제목이다. 없으면 빈 글이다 */
function initialQuery(candidate: PastedCandidate): string {
  if (candidate.kind === "NAME") {
    return candidate.name ?? "";
  }
  if (candidate.kind === "LINK" && candidate.status === "OK") {
    return titleQuery(candidate.title ?? "");
  }
  return "";
}

/**
 * 링크 제목에서 찾을 말을 뗀다. " - 위키백과", " : 네이버 블로그", " | 사이트"처럼
 * 구분자 뒤에 붙은 사이트 이름을 버리고 앞부분만 쓴다. 남는 말이 없으면 제목 그대로다.
 */
export function titleQuery(title: string): string {
  const first = title.split(/\s+[-–—:·|]\s+|\s*[|｜]\s*/)[0]?.trim() ?? "";
  return first !== "" ? first : title.trim();
}

/**
 * 줄을 핀 입력으로 바꾼다. 넣을 수 없는 줄이면 null이다.
 * 카카오 핀은 장소 id와 찾은 검색어만, 직접 핀은 찍은 자리와 입력칸의 이름을 쓴다(결정 0024).
 */
export function rowToPin(row: PasteRow): NewPin | null {
  if (!isRowReady(row)) {
    return null;
  }
  const links: { sourceUrl?: string; imageUrl?: string } = {};
  if (isWebUrl(row.candidate.url)) {
    links.sourceUrl = row.candidate.url;
  }
  if (isWebUrl(row.candidate.imageUrl)) {
    links.imageUrl = row.candidate.imageUrl;
  }
  if (row.spot !== null) {
    const name = normalizePlaceQuery(row.query);
    return {
      position: row.spot,
      category: row.category,
      ...(name !== null ? { name } : {}),
      ...links,
    };
  }
  if (row.chosen === null || row.searched === null) {
    return null;
  }
  return {
    kakao: { placeId: row.chosen.placeId, query: row.searched },
    category: row.category,
    ...links,
  };
}

const SEARCH_CONCURRENCY = 4;

export function createPasteReview(deps: PasteReviewDeps): PasteReview {
  let state = INITIAL_PASTE_STATE;
  const listeners = new Set<() => void>();
  /** 붙여넣기 한 번마다 늘린다. 다른 번호의 응답은 버린다 */
  let generation = 0;
  /** 줄마다 마지막 찾기 번호. 다른 번호의 응답은 버린다 */
  const latest = new Map<string, number>();
  let requests = 0;
  const limit = createLimiter(SEARCH_CONCURRENCY);

  function emit(next: PasteState): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  function updateRow(key: string, change: (row: PasteRow) => PasteRow): void {
    let changed = false;
    const rows = state.rows.map((row) => {
      if (row.key !== key) {
        return row;
      }
      const next = change(row);
      changed ||= next !== row;
      return next;
    });
    if (changed) {
      emit({ ...state, rows });
    }
  }

  function startSearch(key: string): void {
    const row = state.rows.find((r) => r.key === key);
    if (!row || row.result !== null) {
      return;
    }
    const query = normalizePlaceQuery(row.query);
    if (query === null) {
      updateRow(key, (r) => ({
        ...r,
        searched: null,
        find: { type: "needsQuery" },
        chosen: r.spot === null ? null : r.chosen,
        include: r.spot !== null && r.include,
      }));
      return;
    }
    const request = ++requests;
    latest.set(key, request);
    const gen = generation;
    updateRow(key, (r) => ({
      ...r,
      searched: null,
      find: { type: "searching" },
      chosen: null,
      include: r.spot !== null && r.include,
    }));
    const { kakaoPlaceId } = row.candidate;
    const kakaoLink = row.candidate.kind === "KAKAO_MAP" && kakaoPlaceId;
    const pending: Promise<Place[]> = kakaoLink
      ? findById(kakaoPlaceId, query).then((place) => (place ? [place] : []))
      : limit(() => deps.search.searchPlaces(query, 1)).then((r) => r.places);
    pending.then(
      (places) => {
        if (gen !== generation || latest.get(key) !== request) {
          return;
        }
        const only = places.length === 1 ? (places[0] ?? null) : null;
        updateRow(key, (r) => ({
          ...r,
          searched: query,
          find:
            places.length > 0 ? { type: "found", places } : { type: "none" },
          // 하나뿐이면 바로 그 장소로 정한다. 이미 직접 찍었으면 사람이 고른 것을 둔다.
          chosen: r.spot === null ? only : null,
          include: r.spot !== null ? r.include : only !== null,
        }));
      },
      (error: unknown) => {
        if (gen !== generation || latest.get(key) !== request) {
          return;
        }
        updateRow(key, (r) => ({ ...r, find: { type: "error", error } }));
      },
    );
  }

  /**
   * 카카오맵 링크는 장소 id로 정한다. 적은 이름으로 1~3쪽을 찾아 같은 id가 나올 때만 받는다.
   * 다시 찾기의 메모리(resolver)를 보지 않는다. 그 검색어로 실제로 나와야 다른 사람 화면에서도 다시 찾는다.
   */
  async function findById(placeId: string, query: string) {
    for (let page = 1; page <= PLACE_SEARCH_MAX_PAGE; page++) {
      const result = await limit(() => deps.search.searchPlaces(query, page));
      const found = result.places.find((p) => p.placeId === placeId);
      if (found !== undefined) {
        return found;
      }
      if (result.isEnd) {
        return null;
      }
    }
    return null;
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    submit(text, category = "other") {
      if (state.phase === "loading" || pasteProblem(text) !== null) {
        return;
      }
      const gen = ++generation;
      latest.clear();
      emit({ ...INITIAL_PASTE_STATE, phase: "loading" });
      deps.preview(text).then(
        (candidates) => {
          if (gen !== generation) {
            return;
          }
          const rows = candidates.map((candidate, index): PasteRow => ({
            key: `${gen}:${index}`,
            candidate,
            query: initialQuery(candidate),
            searched: null,
            find: { type: "needsQuery" },
            chosen: null,
            spot: null,
            include: false,
            category,
            result: null,
          }));
          emit({ ...INITIAL_PASTE_STATE, phase: "review", rows });
          for (const row of rows) {
            if (row.query !== "") {
              startSearch(row.key);
            }
          }
        },
        (error: unknown) => {
          if (gen !== generation) {
            return;
          }
          emit({ ...INITIAL_PASTE_STATE, phase: "input", error });
        },
      );
    },

    reset() {
      generation++;
      latest.clear();
      emit(INITIAL_PASTE_STATE);
    },

    setQuery(key, query) {
      updateRow(key, (r) => (r.query === query ? r : { ...r, query }));
    },

    search(key) {
      startSearch(key);
    },

    choose(key, placeId) {
      updateRow(key, (r) => {
        if (r.result !== null || r.find.type !== "found") {
          return r;
        }
        const place = r.find.places.find((p) => p.placeId === placeId);
        return place ? { ...r, chosen: place, spot: null, include: true } : r;
      });
    },

    setInclude(key, include) {
      updateRow(key, (r) =>
        r.include === include || (include && !isRowReady(r))
          ? r
          : { ...r, include },
      );
    },

    setCategory(key, category) {
      updateRow(key, (r) => (r.category === category ? r : { ...r, category }));
    },

    startPlacing(key) {
      if (state.placingKey !== key) {
        emit({ ...state, placingKey: key });
      }
    },

    placeAt(latlng) {
      const key = state.placingKey;
      const row = state.rows.find((r) => r.key === key);
      if (key === null || !row || row.result !== null) {
        return false;
      }
      const rows = state.rows.map((r) =>
        r.key === key
          ? {
              ...r,
              spot: { lat: latlng.lat, lng: latlng.lng },
              chosen: null,
              include: true,
            }
          : r,
      );
      emit({ ...state, rows, placingKey: null });
      return true;
    },

    markAdded(keys, results) {
      const byKey = new Map(keys.map((key, i) => [key, results[i]]));
      const rows = state.rows.map((r) => {
        const result = byKey.get(r.key);
        return result ? { ...r, result, include: false } : r;
      });
      emit({ ...state, rows, placingKey: null });
    },
  };
}

/** 줄 카드의 제목. 이름 줄은 이름, 읽은 링크는 제목, 나머지는 링크의 호스트다 */
export function rowTitle(row: PasteRow): string {
  const { candidate } = row;
  if (candidate.kind === "NAME") {
    return candidate.name ?? candidate.line;
  }
  if (candidate.title) {
    return candidate.title;
  }
  if (candidate.kind === "KAKAO_MAP") {
    return "카카오맵 링크";
  }
  return urlHost(candidate.url) ?? candidate.line;
}

/** 링크의 호스트. 읽을 수 없으면 null이다 */
export function urlHost(url: string | null | undefined): string | null {
  if (!url) {
    return null;
  }
  try {
    return new URL(url).host || null;
  } catch {
    return null;
  }
}
