import { useEffect, useLayoutEffect, useRef } from "react";
import "./map.css";
import type { MapView } from "./mapView";
import {
  createPinLayer,
  type PinLayer as Layer,
  type PinLayerCallbacks,
} from "./pinMarkers";
import type { PinView } from "./pinView";

/** 목록에서 이어 보이는 핀 id를 담은 저장소 */
export interface LinkedPinStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => string | null;
}

/**
 * 핀을 지도에 그린다. 화면에 따로 그리는 것은 없고 지도 어댑터의 addMarker로 얹는다.
 * 끄는 동안 문서에 쓰지 않는다. onDragMove로 접속 상태를 보내고 onDragEnd에서 한 번 쓴다.
 */
export function PinLayer({
  map,
  pins,
  linked,
  ...callbacks
}: {
  map: MapView;
  pins: readonly PinView[];
  /**
   * 목록에서 이어 보이는 핀 id(결정 0073). 여기서 구독해 요소의 클래스만 바꾼다.
   * 부르는 쪽은 이 값으로 다시 그리지 않는다.
   */
  linked?: LinkedPinStore | undefined;
} & PinLayerCallbacks) {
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

  useEffect(() => {
    if (!linked) {
      return;
    }
    const apply = () => layerRef.current?.setLinked(linked.getSnapshot());
    apply();
    const off = linked.subscribe(apply);
    return () => {
      off();
      layerRef.current?.setLinked(null);
    };
  }, [map, linked]);

  return null;
}
