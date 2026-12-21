import type { FitPadding, LatLng, MapView } from "./mapView";

/**
 * 점이 가장자리를 비우고 남은 자리의 가운데에 오게 하는 지도 가운데. 지도는 옮기지 않는다.
 * 지금 확대로 센다. 확대를 바꿀 때는 먼저 바꾸고 부른다. padding이 없으면 점이 곧 지도 가운데다.
 */
export function centerFor(
  map: MapView,
  position: LatLng,
  padding?: FitPadding,
): LatLng {
  if (!padding) {
    return position;
  }
  const { top, right, bottom, left } = padding;
  const point = map.toPoint(position);
  return map.toLatLng({
    x: point.x + (right - left) / 2,
    y: point.y + (bottom - top) / 2,
  });
}

/** 확대를 정하고 점을 비우고 남은 자리의 가운데에 둔다. 옮긴 지도 가운데를 돌려준다 */
export function setViewFor(
  map: MapView,
  position: LatLng,
  level: number,
  padding?: FitPadding,
): LatLng {
  map.setView(position, level);
  const center = centerFor(map, position, padding);
  if (padding) {
    map.setView(center, level);
  }
  return center;
}
