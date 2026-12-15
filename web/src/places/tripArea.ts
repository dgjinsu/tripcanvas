import type { LatLng, Place, PlaceSearchResult } from "../api/endpoints";
import { distanceMeters } from "../geo/distance";
import { PLACE_QUERY_MAX_LENGTH, type PlaceSearch } from "./placeSearch";

// 여행 지역에서 가까운 장소 먼저 찾기(결정 0040).
// 지역 이름(trip.region)을 검색해 얻은 중심 좌표는 이 파일의 메모리에만 둔다.
// 문서, 접속 상태, 브라우저 저장소에 쓰지 않는다(결정 0007).

/** 지역 이름으로 보는 낱말 수. 다시 찾을 때 검색어 앞에서 이만큼까지 지역으로 나눠 본다. */
export const REGION_WORDS_MAX = 3;

/** 중심에서 이 거리(m) 안의 장소만 이름으로 바로 고른다. 제주도 양 끝이 들어가는 거리다. */
export const AREA_RADIUS_METERS = 50_000;

export interface RegionCenters {
  /** 지역 이름의 중심 좌표. 지역을 못 찾으면 null이다. 검색이 실패하면 던지고 기억하지 않는다. */
  centerOf(region: string): Promise<LatLng | null>;
}

export interface Area {
  region: string;
  center: LatLng;
}

export interface NearbyResult extends PlaceSearchResult {
  /** 이 결과의 장소로 핀을 만들 때 `kakao.query`로 쓰는 말. 없으면 찾은 검색어 그대로다. */
  pinQuery?: string;
  /** 여행 지역. 못 찾았으면 없다. */
  area?: Area;
}

/** 여행 지역에서 가까운 결과를 먼저 주는 검색. */
export interface NearbySearch {
  /**
   * 이어 받는 쪽은 1쪽 결과의 `area`를 `started`로 넘긴다(없었으면 null).
   * 그사이 여행 지역이 바뀌어도 같은 지역으로 찾아야 쪽이 이어지고 `pinQuery`가 맞는다.
   */
  searchPlaces(
    query: string,
    page: number,
    started?: Area | null,
  ): Promise<NearbyResult>;
}

export interface TripArea extends RegionCenters, NearbySearch {
  /** 여행 지역이 바뀌었다. 다음 검색부터 새 지역을 쓴다. */
  setRegion(region: string): void;
}

/**
 * 핀에 남길 검색어. 지역과 찾은 말은 둘 다 사람이 쓴 글이다.
 * 지역을 붙일 수 없으면 null이다. 그때는 좌표 없이 찾고 찾은 말만 남긴다.
 *
 * - 찾은 말이 이미 지역으로 시작한다.
 * - 지역이 세 낱말보다 길어 다시 나눌 수 없거나, 붙이면 100자를 넘는다.
 */
export function regionQuery(region: string, query: string): string | null {
  if (
    region === "" ||
    region.split(" ").length > REGION_WORDS_MAX ||
    query === region ||
    query.startsWith(`${region} `)
  ) {
    return null;
  }
  const joined = `${region} ${query}`;
  return joined.length > PLACE_QUERY_MAX_LENGTH ? null : joined;
}

/** 검색어를 "지역 이름"으로 나누는 방법들. 짧은 지역부터다. 한 낱말이면 없다. */
export function splitRegionQuery(
  query: string,
): { region: string; name: string }[] {
  const splits: { region: string; name: string }[] = [];
  for (const gap of query.matchAll(/\s+/g)) {
    if (splits.length === REGION_WORDS_MAX) {
      break;
    }
    splits.push({
      region: tidy(query.slice(0, gap.index)),
      name: query.slice(gap.index + gap[0].length),
    });
  }
  return splits;
}

/**
 * 결과 가운데 이름이 찾은 말과 같은 곳. 여행 지역 안에 하나만 있을 때만 준다.
 * "강릉"에서 "중앙시장"을 찾으면 "강릉중앙시장"도 같은 이름으로 본다. 띄어쓰기와 대소문자는 보지 않는다.
 */
export function placeByName(
  places: readonly Place[],
  query: string,
  area: Area | undefined,
): Place | null {
  if (!area) {
    return null;
  }
  const region = compact(area.region);
  const typed = compact(query);
  // "부산 자갈치시장"처럼 지역을 적었으면 뗀 이름과도 견준다. "부산역"은 떼지 않는다.
  const name = query.startsWith(`${area.region} `)
    ? compact(query.slice(area.region.length))
    : typed;
  const same = places.filter((place) => {
    const placeName = compact(place.name ?? "");
    return (
      (placeName === typed ||
        placeName === name ||
        placeName === region + name) &&
      distanceMeters(area.center, place) <= AREA_RADIUS_METERS
    );
  });
  return same.length === 1 ? (same[0] ?? null) : null;
}

export function createTripArea(
  search: Pick<PlaceSearch, "searchPlaces">,
  initialRegion: string,
): TripArea {
  let current = tidy(initialRegion);
  /** 지역 이름마다 한 번만 찾는다. 진행 중인 요청도 나눠 쓴다. */
  const centers = new Map<string, Promise<LatLng | null>>();

  function centerOf(text: string): Promise<LatLng | null> {
    const region = tidy(text);
    const known = centers.get(region);
    if (known !== undefined) {
      return known;
    }
    const pending = search.searchPlaces(region, 1).then(
      (result) => middleOf(result.places),
      (error: unknown) => {
        centers.delete(region);
        throw error;
      },
    );
    centers.set(region, pending);
    return pending;
  }

  async function currentArea(): Promise<Area | null> {
    const region = current;
    if (region === "") {
      return null;
    }
    // 지역을 못 찾거나 검색이 실패하면 좌표 없이 찾는다.
    const center = await centerOf(region).catch(() => null);
    return center && { region, center };
  }

  return {
    centerOf,

    setRegion(region) {
      current = tidy(region);
    },

    async searchPlaces(query, page, started) {
      const area = started === undefined ? await currentArea() : started;
      if (area === null) {
        return search.searchPlaces(query, page);
      }
      const pinQuery = regionQuery(area.region, query);
      return pinQuery === null
        ? { ...(await search.searchPlaces(query, page)), area }
        : {
            ...(await search.searchPlaces(query, page, area.center)),
            area,
            pinQuery,
          };
    },
  };
}

/** 장소들의 위도와 경도 중앙값. 첫 결과 하나보다 지역 가운데에 가깝고, 동떨어진 결과에 끌려가지 않는다. */
function middleOf(places: readonly Place[]): LatLng | null {
  if (places.length === 0) {
    return null;
  }
  return {
    lat: median(places.map((place) => place.lat)),
    lng: median(places.map((place) => place.lng)),
  };
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? NaN;
}

function tidy(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

function compact(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}
