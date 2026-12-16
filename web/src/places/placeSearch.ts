import {
  addressAt,
  searchPlaces,
  type Address,
  type LatLng,
  type PlaceSearchResult,
} from "../api/endpoints";

// 검색 어댑터(결정 0016). 화면은 이 인터페이스로만 장소를 찾는다.
// 카카오를 직접 부르지 않는다. REST 키는 API 서버에만 있다.

/** 검색어는 앞뒤 공백을 지우고 이 길이까지 받는다. 핀의 `kakao.query`도 같다. */
export const PLACE_QUERY_MAX_LENGTH = 100;

/** API가 주는 마지막 쪽. 다시 찾기도 여기까지만 본다. */
export const PLACE_SEARCH_MAX_PAGE = 3;

/** 입력이 멈추고 이만큼 지나야 찾는다. */
export const PLACE_SEARCH_DEBOUNCE_MS = 300;

/** 검색 결과 목록 아래에 적는 출처(결정 0007). */
export const PLACE_SEARCH_ATTRIBUTION = "장소 검색: 카카오맵 오픈 API";

export interface PlaceSearch {
  /** `GET /api/places/search`. page는 1~3이다. `center`가 있으면 그 자리에서 가까운 결과가 먼저 온다. */
  searchPlaces(
    query: string,
    page: number,
    center?: LatLng,
  ): Promise<PlaceSearchResult>;
  /** `GET /api/places/address`. */
  addressAt(latlng: LatLng): Promise<Address>;
}

/**
 * 사람이 친 검색어를 API에 보낼 모양으로 맞춘다.
 * 앞뒤 공백을 지우고 100자에서 자른다. 남는 글이 없으면 null이다.
 * 핀에 `kakao.query`로 쓸 때도 이 값을 쓴다. 다시 찾을 때 같은 검색어로 찾아야 해서다.
 */
export function normalizePlaceQuery(text: string): string | null {
  let query = text.trim().slice(0, PLACE_QUERY_MAX_LENGTH);
  // 이모지 같은 두 칸짜리 글자의 반쪽만 남았으면 버린다.
  if (/[\uD800-\uDBFF]$/.test(query)) {
    query = query.slice(0, -1);
  }
  query = query.trimEnd();
  return query === "" ? null : query;
}

/**
 * API 서버를 부르는 검색 어댑터.
 * 토큰은 부를 때마다 `getToken()`으로 읽는다. 토큰이 바뀌어도 어댑터를 다시 만들지 않는다.
 */
export function createApiPlaceSearch(getToken: () => string): PlaceSearch {
  return {
    searchPlaces: (query, page, center) =>
      searchPlaces(getToken(), query, page, center),
    addressAt: (latlng) => addressAt(getToken(), latlng),
  };
}
