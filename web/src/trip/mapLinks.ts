import type { LatLng } from "../geo/latLng";

// 해외 여행의 지도 링크(결정 0088). 카카오맵과 네이버 지도는 해외를 거의 그리지 않는다.
// 구글 지도의 공개 주소(Maps URLs)는 키 없이 열린다. 휴대폰에서는 지도 앱으로 열린다.
// 넘기는 것은 사람이 찍었거나 OpenStreetMap에서 받은 좌표뿐이다. 카카오에서 받은 값은 넘기지 않는다(결정 0007).

/** 구글 지도에서 그 자리를 보여 주는 주소 */
export function googleMapsLink(position: LatLng): string {
  return `https://www.google.com/maps/search/?api=1&query=${String(position.lat)},${String(position.lng)}`;
}

/** 구글 지도에서 그 자리까지 길을 찾는 주소. 출발은 지금 자리다 */
export function googleRouteLink(position: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${String(position.lat)},${String(position.lng)}`;
}
