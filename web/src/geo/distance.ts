// 직선 거리. 이동 시간은 여기서 어림하지 않고 API 서버에 물어본다(trip/travelTime.ts).
// React, 카카오, Yjs를 가져오지 않는다.
import type { LatLng } from "./latLng";

/** 지구 반지름(m). 국내 거리에서는 구면으로 계산해도 오차가 1% 안이다 */
const EARTH_RADIUS_M = 6_371_000;

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** 두 점 사이의 직선(대원) 거리(m). 하버사인 공식이다 */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.lat)) *
      Math.cos(toRadians(b.lat)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 거리 글. km로 소수 한 자리까지 쓴다. 0.1km보다 짧으면 "0.1km 미만"이다 */
export function formatKm(meters: number): string {
  if (meters < 50) {
    return "0.1km 미만";
  }
  return `${(meters / 1000).toFixed(1)}km`;
}

export interface RouteLegs {
  /** 줄마다 앞 장소에서 온 거리(m). 첫 장소와 위치를 모르는 장소는 null이다 */
  legs: (number | null)[];
  /** 구간 거리의 합(m) */
  total: number;
}

/**
 * 순서대로 놓인 장소들의 구간 거리. 위치를 모르는 장소는 건너뛰고 그 앞뒤를 잇는다(docs/realtime.md).
 */
export function routeLegs(positions: readonly (LatLng | null)[]): RouteLegs {
  let last: LatLng | null = null;
  let total = 0;
  const legs = positions.map((position) => {
    if (position === null) {
      return null;
    }
    const leg = last === null ? null : distanceMeters(last, position);
    last = position;
    if (leg !== null) {
      total += leg;
    }
    return leg;
  });
  return { legs, total };
}
