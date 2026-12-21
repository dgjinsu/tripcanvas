import type { Place } from "../api/endpoints";
import { PIN_TEXT_MAX, type NewPin } from "../collab/pins";

/**
 * 검색 결과로 만들 새 핀(결정 0088).
 *
 * - 해외 장소(OpenStreetMap)면 위치, 이름, 장소 id를 담은 직접 핀이다. 다시 찾지 않는다.
 * - 카카오 장소면 장소 id와 검색어만 담은 카카오 핀이다(결정 0007). 검색어가 없으면 null이다.
 */
export function placePinInput(
  place: Place,
  pinQuery: string | null | undefined,
): NewPin | null {
  if (place.osm !== undefined) {
    const name = (place.name ?? "").trim().slice(0, PIN_TEXT_MAX).trimEnd();
    return {
      position: { lat: place.lat, lng: place.lng },
      osm: place.osm,
      ...(name !== "" ? { name } : {}),
    };
  }
  if (!pinQuery) {
    return null;
  }
  return { kakao: { placeId: place.placeId, query: pinQuery } };
}
