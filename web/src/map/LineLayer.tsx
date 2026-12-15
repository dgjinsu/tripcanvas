import { useEffect, useRef } from "react";
import {
  createLineLayer,
  type LineLayer as Layer,
  type LineView,
} from "./mapLines";
import type { MapView } from "./mapView";

/** 선을 지도에 그린다. 화면에 따로 그리는 것은 없고 지도 어댑터의 addLine으로 그린다 */
export function LineLayer({
  map,
  lines,
}: {
  map: MapView;
  lines: readonly LineView[];
}) {
  const layerRef = useRef<Layer | null>(null);

  useEffect(() => {
    const layer = createLineLayer(map);
    layerRef.current = layer;
    return () => {
      layer.destroy();
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layerRef.current?.update(lines);
  }, [map, lines]);

  return null;
}
