import type { LatLng, Place, PlaceSearchResult } from "../api/endpoints";
import {
  normalizePlaceQuery,
  PLACE_SEARCH_MAX_PAGE,
  type PlaceSearch,
} from "./placeSearch";
import { splitRegionQuery, type RegionCenters } from "./tripArea";

// 카카오 핀 다시 찾기(결정 0007, 0016).
// 핀에는 장소 id와 검색어만 있다. 이름·위치·주소는 화면이 검색어로 다시 찾아 메모리에만 둔다.
// localStorage, IndexedDB, 접속 상태에 두지 않는다. 화면을 닫으면 버린다.

/** 핀의 `kakao` 필드. */
export interface KakaoPinRef {
  placeId: string;
  query: string;
}

export interface PlaceResolver {
  /**
   * 검색어로 1~3쪽을 차례로 찾아 같은 장소 id의 장소를 돌려준다.
   * 찾거나 마지막 쪽이면 멈춘다. 없으면 검색어를 "지역 이름"으로 나눠, 그 지역에서 가까운 순서로
   * 다시 1~3쪽을 본다(결정 0040). 그래도 없으면 null이다. 지금 여행 지역은 보지 않는다.
   * 실패하면 던진다. 실패는 기억하지 않으므로 다시 부르면 다시 찾는다.
   */
  resolveKakaoPin(ref: KakaoPinRef): Promise<Place | null>;
  /** 검색 결과에서 고른 장소를 넣어 둔다. 방금 만든 핀을 다시 찾지 않게 한다. */
  remember(place: Place): void;
  /** 이미 찾은 장소. 없으면 undefined다. 그리기처럼 기다릴 수 없는 곳에서 쓴다. */
  peek(placeId: string): Place | undefined;
}

export interface PlaceResolverOptions {
  /** 동시에 보내는 검색 수. */
  concurrency?: number;
  /** 지역 이름의 중심 좌표. 없으면 검색어 그대로만 찾는다. */
  centers?: RegionCenters;
}

/** HTTP/1.1에서 브라우저가 한 서버에 여는 연결 수와 같다. 더 늘려도 개발 서버에서는 줄을 선다(결정 0046). */
export const DEFAULT_RESOLVE_CONCURRENCY = 6;

export function createPlaceResolver(
  search: Pick<PlaceSearch, "searchPlaces">,
  {
    concurrency = DEFAULT_RESOLVE_CONCURRENCY,
    centers,
  }: PlaceResolverOptions = {},
): PlaceResolver {
  /** 찾은 장소. 장소 id가 키다. */
  const places = new Map<string, Place>();
  /** 검색어, 쪽, 중심 좌표마다 한 번만 부른다. 진행 중인 요청도 나눠 쓴다. 실패하면 지운다. */
  const pages = new Map<string, Promise<PlaceSearchResult>>();
  const limit = createLimiter(Math.max(1, Math.floor(concurrency)));

  function fetchPage(
    query: string,
    page: number,
    center?: LatLng,
  ): Promise<PlaceSearchResult> {
    const key = `${page}\n${center ? `${center.lat},${center.lng}` : ""}\n${query}`;
    const known = pages.get(key);
    if (known !== undefined) {
      return known;
    }
    const pending = limit(() =>
      center
        ? search.searchPlaces(query, page, center)
        : search.searchPlaces(query, page),
    ).then(
      (result) => {
        for (const place of result.places) {
          places.set(place.placeId, place);
        }
        return result;
      },
      (error: unknown) => {
        if (pages.get(key) === pending) {
          pages.delete(key);
        }
        throw error;
      },
    );
    pages.set(key, pending);
    return pending;
  }

  /** 1~3쪽에서 같은 장소 id를 찾는다. 없으면 null이다. */
  async function findIn(
    placeId: string,
    query: string,
    center?: LatLng,
  ): Promise<Place | null> {
    for (let page = 1; page <= PLACE_SEARCH_MAX_PAGE; page++) {
      const result = await fetchPage(query, page, center);
      const found = result.places.find((place) => place.placeId === placeId);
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
    async resolveKakaoPin({ placeId, query }) {
      const known = places.get(placeId);
      if (known !== undefined) {
        return known;
      }
      const normalized = normalizePlaceQuery(query);
      if (placeId === "" || normalized === null) {
        return null;
      }
      const whole = await findIn(placeId, normalized);
      if (whole !== null || !centers) {
        return whole;
      }
      for (const { region, name } of splitRegionQuery(normalized)) {
        // 그사이 다른 핀의 검색 결과에서 나왔을 수 있다.
        const seen = places.get(placeId);
        if (seen !== undefined) {
          return seen;
        }
        const center = await limit(() => centers.centerOf(region));
        const near = center && (await findIn(placeId, name, center));
        if (near) {
          return near;
        }
      }
      return null;
    },

    remember(place) {
      places.set(place.placeId, place);
    },

    peek(placeId) {
      return places.get(placeId);
    },
  };
}

/** 동시에 `max`개까지만 돌리고 나머지는 온 순서대로 기다리게 한다. */
export function createLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];

  function next(): void {
    active--;
    waiting.shift()?.();
  }

  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const start = () => {
        active++;
        // task가 바로 던져도 거절로 받는다.
        void Promise.resolve().then(task).then(resolve, reject).finally(next);
      };
      if (active < max) {
        start();
      } else {
        waiting.push(start);
      }
    });
}
