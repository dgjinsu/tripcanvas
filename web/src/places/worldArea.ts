import type { LatLng } from "../api/endpoints";
import type { PlaceSearch } from "./placeSearch";
import type { Area, TripArea } from "./tripArea";

// 해외 여행의 "여행 지역에서 가까운 장소 먼저"(결정 0040, 0087).
// 국내와 달리 핀에 검색어를 남기지 않는다. 해외 핀은 위치와 이름을 문서에 두고 다시 찾지 않아서다.
// 지역 이름은 여행 나라 안의 첫 결과로 중심을 잡는다. 못 찾으면 좌표 없이 찾고, 결과는 여행 나라를 앞에 둔다.
// 공용 검색 서버는 한국어 이름을 모른다. "오사카"는 못 찾고 "Osaka"는 찾는다.

export function createWorldArea(
  search: Pick<PlaceSearch, "searchPlaces">,
  initialRegion: string,
  country: string,
): TripArea {
  let current = tidy(initialRegion);
  /** 지역 이름마다 한 번만 찾는다. 진행 중인 요청도 나눠 쓴다. */
  const centers = new Map<string, Promise<LatLng | null>>();

  function centerOf(text: string): Promise<LatLng | null> {
    const region = tidy(text);
    if (region === "") {
      return Promise.resolve(null);
    }
    const known = centers.get(region);
    if (known !== undefined) {
      return known;
    }
    const pending = search.searchPlaces(region, 1).then(
      (result) => {
        const first = result.places.find(
          (place) => place.countryCode === country,
        );
        return first ? { lat: first.lat, lng: first.lng } : null;
      },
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
      return { ...(await search.searchPlaces(query, page, area.center)), area };
    },
  };
}

function tidy(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}
