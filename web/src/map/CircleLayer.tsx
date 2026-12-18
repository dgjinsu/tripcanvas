import { useEffect, useRef } from "react";
import {
  createCircleLayer,
  type CircleLayer as Layer,
  type CircleView,
} from "./mapCircles";
import type { MapView } from "./mapView";

/** 원을 지도에 그린다. 화면에 따로 그리는 것은 없고 지도 어댑터의 addCircle로 그린다 */
export function CircleLayer({
  map,
  circles,
}: {
  map: MapView;
  circles: readonly CircleView[];
}) {
  const layerRef = useRef<Layer | null>(null);

  useEffect(() => {
    const layer = createCircleLayer(map);
    layerRef.current = layer;
    return () => {
      layer.destroy();
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layerRef.current?.update(circles);
  }, [map, circles]);

  return null;
}
