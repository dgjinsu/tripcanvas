import {
  searchWorldPlaces,
  searchWorldPlacesInKorean,
  worldAddressAt,
  type Place,
  type WorldPlace,
  type WorldSearchResult,
} from "../api/endpoints";
import type { LatLng } from "../geo/latLng";
import { DOMESTIC } from "../trip/countries";
import { createLimiter } from "./placeResolver";
import type { PlaceSearch } from "./placeSearch";

// 해외 여행의 장소 검색(결정 0087). 화면은 국내와 같은 PlaceSearch로 부른다.
// API 서버가 OpenStreetMap 자료를 찾는 Photon을 대신 부른다. 키는 없고, 공용 서버라 적게 부른다.
// 한글이 든 검색어는 Nominatim으로 찾는다(결정 0096). 이름이 한국어로 온다.
// Nominatim 공개 서버는 자동 완성을 막고 1초에 한 번까지다. 검색칸은 사람이 검색을 누를 때만 찾는다.
// 결과의 이름과 위치는 ODbL 자료라 핀에 저장해도 된다. 출처는 검색 결과 아래와 지도에 적는다.

/** 검색 결과 목록 아래에 적는 출처. OpenStreetMap 자료를 쓰면 꼭 적는다(ODbL) */
export const WORLD_SEARCH_ATTRIBUTION =
  "장소 검색: Photon · Nominatim · © OpenStreetMap 기여자";

/** 한글(음절이나 자모)이 하나라도 있으면 참이다. 이런 검색어는 한국어 검색으로 찾는다(결정 0096) */
export function hasHangul(text: string): boolean {
  return /\p{Script=Hangul}/u.test(text);
}

/** 장소 하나의 OpenStreetMap 주소 */
export function osmPlaceUrl(osm: string): string {
  return `https://www.openstreetmap.org/${osm}`;
}

/** 해외 장소를 화면의 장소 모양으로 바꾼다. 장소 id는 OpenStreetMap 장소 id다 */
export function worldPlaceToPlace(place: WorldPlace): Place {
  return {
    placeId: place.osmId,
    osm: place.osmId,
    name: place.name,
    category: place.category,
    address: place.address,
    roadAddress: null,
    phone: null,
    lat: place.lat,
    lng: place.lng,
    placeUrl: osmPlaceUrl(place.osmId),
    ...(place.countryCode ? { countryCode: place.countryCode } : {}),
  };
}

/**
 * 여행 나라의 장소를 앞에 두고 나머지는 받은 순서대로 둔다.
 * 같은 이름의 도시가 다른 나라에도 많다(예: 미국의 Paris).
 */
export function inCountryFirst(
  places: readonly Place[],
  country: string,
): Place[] {
  const inside = places.filter((place) => place.countryCode === country);
  const outside = places.filter((place) => place.countryCode !== country);
  return [...inside, ...outside];
}

export interface WorldSearchApi {
  search: (query: string, near?: LatLng) => Promise<WorldSearchResult>;
  /** 한글이 든 검색어를 찾는다(결정 0096). 없으면 한글 검색어도 `search`로 찾는다 */
  searchKorean?: (query: string, near?: LatLng) => Promise<WorldSearchResult>;
  address: (latlng: LatLng) => Promise<{ address: string | null }>;
}

/**
 * 해외 여행의 검색 어댑터. 쪽이 없어서 1쪽 결과가 늘 마지막 쪽이다.
 * 2쪽부터는 부르지 않고 빈 결과를 준다.
 * 한글이 든 검색어는 한국어 검색으로 보내고 한 번에 하나씩 부른다.
 * 서버가 1초에 한 번씩만 부르므로, 붙여넣기처럼 여럿을 한꺼번에 보내면 서버에서 밀려 실패한다.
 */
export function createWorldPlaceSearch(
  api: WorldSearchApi,
  country: string | (() => string),
): PlaceSearch {
  const countryNow = typeof country === "string" ? () => country : country;
  const oneAtATime = createLimiter(1);
  const { searchKorean } = api;
  return {
    async searchPlaces(query, page, center) {
      if (page > 1) {
        return { places: [], isEnd: true };
      }
      const result =
        searchKorean && hasHangul(query)
          ? await oneAtATime(() => searchKorean(query, center))
          : await api.search(query, center);
      return {
        places: inCountryFirst(
          result.places.map(worldPlaceToPlace),
          countryNow(),
        ),
        isEnd: true,
      };
    },
    async addressAt(latlng) {
      const { address } = await api.address(latlng);
      return { address, roadAddress: null };
    },
  };
}

/** API 서버를 부르는 해외 검색. 토큰은 부를 때마다 `getToken()`으로 읽는다 */
export function apiWorldSearch(getToken: () => string): WorldSearchApi {
  return {
    search: (query, near) => searchWorldPlaces(getToken(), query, near),
    searchKorean: (query, near) =>
      searchWorldPlacesInKorean(getToken(), query, near),
    address: (latlng) => worldAddressAt(getToken(), latlng),
  };
}

/**
 * 나라에 따라 카카오 검색과 해외 검색을 고르는 검색. 공유받기처럼 여행을 바꿔 고르는 화면이 쓴다.
 * 나라는 부를 때마다 읽는다.
 */
export function createCountrySearch(
  kakao: PlaceSearch,
  world: WorldSearchApi,
  getCountry: () => string,
): PlaceSearch {
  const overseas = createWorldPlaceSearch(world, getCountry);
  const pick = () => (getCountry() === DOMESTIC ? kakao : overseas);
  return {
    searchPlaces: (query, page, center) =>
      pick().searchPlaces(query, page, center),
    addressAt: (latlng) => pick().addressAt(latlng),
  };
}

/** 카카오 핀을 다시 찾지 않는 검색. 해외 지도에는 카카오에서 찾은 위치를 그리지 않는다(결정 0088) */
export const NO_KAKAO_SEARCH: Pick<PlaceSearch, "searchPlaces"> = {
  searchPlaces: () => Promise.resolve({ places: [], isEnd: true }),
};
