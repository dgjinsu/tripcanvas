import { useEffect, useRef } from "react";
import type { MapView } from "../map/mapView";
import { otherDevices, remoteCursors, type AwarenessLike } from "./awareness";
import { createCursorRenderer } from "./cursorRenderer";
import "./presence.css";

/**
 * 남의 커서를 그리는 층. MapCanvas의 children으로 지도 상자 위에 둔다.
 * 기기마다 커서 하나를 그린다. 내 기기는 빼고, 같은 참여자의 다른 기기는 그린다.
 */
export function CursorLayer({
  map,
  awareness,
}: {
  map: MapView;
  awareness: AwarenessLike;
}) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) {
      return;
    }
    const renderer = createCursorRenderer({ map, layer });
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
  }, [map, awareness]);

  return (
    <div ref={layerRef} className="cursor-layer" data-testid="cursor-layer" />
  );
}
