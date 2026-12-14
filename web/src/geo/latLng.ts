// 위도·경도 하나. 지도 어댑터, 접속 상태, 핀 데이터, 장소 API가 모두 이 모양을 쓴다(결정 0016).
// React, 카카오, Yjs를 가져오지 않는다.

export interface LatLng {
  lat: number;
  lng: number;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 위도 -90~90, 경도 -180~180 안의 유한한 숫자면 true다. 다른 기기나 문서에서 받은 값을 믿지 않고 이것으로 본다. */
export function isLatLng(value: unknown): value is LatLng {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const { lat, lng } = value as Record<string, unknown>;
  return (
    isFiniteNumber(lat) &&
    isFiniteNumber(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function sameLatLng(a: LatLng, b: LatLng): boolean {
  return a.lat === b.lat && a.lng === b.lng;
}
