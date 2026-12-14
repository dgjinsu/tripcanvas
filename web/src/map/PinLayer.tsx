import { useEffect, useLayoutEffect, useRef } from "react";
import "./map.css";
import type { MapView } from "./mapView";
import {
  createPinLayer,
  type PinLayer as Layer,
  type PinLayerCallbacks,
} from "./pinMarkers";
import type { PinView } from "./pinView";

/**
 * 핀을 지도에 그린다. 화면에 따로 그리는 것은 없고 지도 어댑터의 addMarker로 얹는다.
 * 끄는 동안 문서에 쓰지 않는다. onDragMove로 접속 상태를 보내고 onDragEnd에서 한 번 쓴다.
 */
export function PinLayer({
  map,
  pins,
  ...callbacks
}: { map: MapView; pins: readonly PinView[] } & PinLayerCallbacks) {
  const callbacksRef = useRef<PinLayerCallbacks>(callbacks);
  const layerRef = useRef<Layer | null>(null);

  useLayoutEffect(() => {
    callbacksRef.current = callbacks;
  });

  useEffect(() => {
    const layer = createPinLayer(map, () => callbacksRef.current);
    layerRef.current = layer;
    return () => {
      layer.destroy();
      layerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    layerRef.current?.update(pins);
  }, [map, pins]);

  return null;
}
