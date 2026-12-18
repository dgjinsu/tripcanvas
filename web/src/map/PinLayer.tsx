import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { createClusterLayer, type ClusterLayer } from "./clusterMarkers";
import "./map.css";
import type { MapView } from "./mapView";
import {
  clusterPins,
  clustersAt,
  sameClusters,
  type ClusteredPins,
  type PinCluster,
} from "./pinClusters";
import {
  createPinLayer,
  type PinLayer as Layer,
  type PinLayerCallbacks,
} from "./pinMarkers";
import type { PinView } from "./pinView";

const NO_CLUSTERS: readonly PinCluster[] = [];
/** 목록에서 이어 보이는 핀 id를 담은 저장소 */
export interface LinkedPinStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => string | null;
}

/**
 * 핀을 지도에 그린다. 화면에 따로 그리는 것은 없고 지도 어댑터의 addMarker로 얹는다.
 * 끄는 동안 문서에 쓰지 않는다. onDragMove로 접속 상태를 보내고 onDragEnd에서 한 번 쓴다.
 *
 * onOpenCluster를 주면 화면에서 겹치는 clusterable 핀을 숫자 동그라미 하나로 묶는다(결정 0074).
 * 같은 확대에서는 지도를 끌어도 묶음이 같으므로 확대 레벨이 바뀔 때와 핀이 바뀔 때만 다시 센다.
 */
export function PinLayer({
  map,
  pins,
  onOpenCluster,
  linked,
  ...callbacks
}: {
  map: MapView;
  pins: readonly PinView[];
  /** 묶음을 눌렀다. 지도를 옮기는 것은 부르는 쪽이 한다 */
  onOpenCluster?: (cluster: PinCluster) => void;
  /**
   * 목록에서 이어 보이는 핀 id(결정 0073). 여기서 구독해 요소의 클래스만 바꾼다.
   * 부르는 쪽은 이 값으로 다시 그리지 않는다.
   */
  linked?: LinkedPinStore | undefined;
} & PinLayerCallbacks) {
  const callbacksRef = useRef<PinLayerCallbacks>(callbacks);
  const openRef = useRef(onOpenCluster);
  const layerRef = useRef<Layer | null>(null);
  const clusterLayerRef = useRef<ClusterLayer | null>(null);
  const level = useMapLevel(map);
  const grouping = onOpenCluster !== undefined && clustersAt(level);
  const clustered = useMemo<ClusteredPins>(() => {
    // 같은 핀이라도 확대가 바뀌면 화면 거리가 달라진다.
    void level;
    return grouping
      ? clusterPins(pins, (latlng) => map.toPoint(latlng))
      : { pins, clusters: NO_CLUSTERS };
  }, [map, pins, grouping, level]);
  /** 마지막으로 지도에 그린 핀 목록과 묶음 */
  const applied = useRef<{
    input: readonly PinView[];
    clusters: readonly PinCluster[];
  } | null>(null);

  useLayoutEffect(() => {
    callbacksRef.current = callbacks;
    openRef.current = onOpenCluster;
  });

  useEffect(() => {
    const layer = createPinLayer(map, () => callbacksRef.current);
    const clusterLayer = createClusterLayer(map, () => openRef.current);
    layerRef.current = layer;
    clusterLayerRef.current = clusterLayer;
    applied.current = null;
    return () => {
      layer.destroy();
      clusterLayer.destroy();
      layerRef.current = null;
      clusterLayerRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    // 확대만 바뀌고 묶음이 그대로면 마커를 고치지 않는다.
    const prev = applied.current;
    if (
      prev?.input === pins &&
      sameClusters(prev.clusters, clustered.clusters)
    ) {
      return;
    }
    // 누른 채 아직 움직이지 않은 핀은 끄는 핀(dragId)으로 알려지기 전이다. 그사이 남이 옆에 후보를 넣어도
    // 묶어 감추지 않는다. 감추면 끌기가 소리 없이 버려진다.
    const pressed = layerRef.current?.pressedId() ?? null;
    const next =
      pressed !== null &&
      clustered.clusters.some((cluster) => cluster.ids.includes(pressed))
        ? clusterPins(
            pins.map((pin) =>
              pin.id === pressed ? { ...pin, clusterable: false } : pin,
            ),
            (latlng) => map.toPoint(latlng),
          )
        : clustered;
    applied.current = { input: pins, clusters: next.clusters };
    layerRef.current?.update(next.pins);
    clusterLayerRef.current?.update(next.clusters);
  }, [map, pins, clustered]);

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

/** 지도의 확대 레벨. 바뀔 때만 다시 그린다. 지도를 끌기만 하면 다시 그리지 않는다 */
function useMapLevel(map: MapView): number {
  const subscribe = useCallback(
    (onChange: () => void) => map.onViewChange(onChange),
    [map],
  );
  return useSyncExternalStore(subscribe, () => map.getView().level);
}
