import { useEffect, useRef } from "react";
import type { LatLng, MapView } from "../map/mapView";
import { otherDevices, remoteCursors, type AwarenessLike } from "./awareness";
import { createCursorRenderer } from "./cursorRenderer";
import type { EdgeInsets, Size } from "./edge";
import "./presence.css";

/**
 * 남의 커서를 그리는 층. MapCanvas의 children으로 지도 상자 위에 둔다.
 * 기기마다 커서 하나를 그린다. 내 기기는 빼고, 같은 참여자의 다른 기기는 그린다.
 */
export function CursorLayer({
  map,
  awareness,
  onGoTo,
  insets,
}: {
  map: MapView;
  awareness: AwarenessLike;
  /** 화면 밖 커서를 눌러 그곳으로 지도를 옮긴다. 렌더마다 같은 함수여야 한다. 기본은 지도를 바로 옮긴다 */
  onGoTo?: (position: LatLng) => void;
  /** 화면 밖 커서를 가장자리에서 띄울 거리. null이면 감춘다. 렌더마다 같은 함수여야 한다 */
  insets?: ((size: Size) => EdgeInsets | null) | undefined;
}) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) {
      return;
    }
    const renderer = createCursorRenderer({
      map,
      layer,
      ...(onGoTo ? { onGoTo } : {}),
      ...(insets ? { insets } : {}),
    });
    const sync = () =>
      renderer.setCursors(
        remoteCursors(otherDevices(awareness.getStates(), awareness.clientID)),
      );
    sync();
    awareness.on("change", sync);
    return () => {
      awareness.off("change", sync);
      renderer.stop();
    };
  }, [map, awareness, onGoTo, insets]);

  return (
    <div ref={layerRef} className="cursor-layer" data-testid="cursor-layer" />
  );
}
