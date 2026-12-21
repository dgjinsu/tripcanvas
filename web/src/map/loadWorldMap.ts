import type { MapLoader } from "./mapView";

/**
 * 해외 여행의 지도를 불러온다(결정 0087). MapLibre는 크기가 커서 해외 여행을 열 때만 받는다.
 * 받지 못하면 거절한다. 다시 부르면 다시 받는다.
 */
export const loadWorldMap: MapLoader = async () => {
  const { createWorldMapView } = await import("./worldMapView");
  return createWorldMapView;
};
