import { useEffect, useRef, useState } from "react";
import type { LatLng, MapView } from "../map/mapView";
import { otherDevices, remoteCursors, type AwarenessLike } from "./awareness";
import { createChatAnnouncer } from "./chatAnnouncer";
import { createCursorMemory } from "./chatCursors";
import { createChatExpiry } from "./chatExpiry";
import { createCursorRenderer } from "./cursorRenderer";
import type { EdgeInsets, Size } from "./edge";
import "./presence.css";

/**
 * 남의 커서를 그리는 층. MapCanvas의 children으로 지도 상자 위에 둔다.
 * 기기마다 커서 하나를 그린다. 내 기기는 빼고, 같은 참여자의 다른 기기는 그린다.
 * 커서 옆에 치는 글은 이름표에 그리고, 다 친 글은 낭독기에 알린다(결정 0056).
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
  const logRef = useRef<HTMLDivElement>(null);
  const [withLastCursor] = useState(createCursorMemory);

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
    const sync = () => {
      const devices = otherDevices(awareness.getStates(), awareness.clientID);
      renderer.setCursors(remoteCursors(withLastCursor(expiry.fresh(devices))));
    };
    const expiry = createChatExpiry(sync);
    sync();
    awareness.on("change", sync);
    return () => {
      awareness.off("change", sync);
      expiry.stop();
      renderer.stop();
    };
  }, [map, awareness, onGoTo, insets, withLastCursor]);

  useEffect(() => {
    const log = logRef.current;
    if (!log) {
      return;
    }
    const announcer = createChatAnnouncer(log);
    const sync = () =>
      announcer.update(otherDevices(awareness.getStates(), awareness.clientID));
    sync();
    awareness.on("change", sync);
    return () => {
      awareness.off("change", sync);
      announcer.stop();
    };
  }, [awareness]);

  return (
    <>
      <div ref={layerRef} className="cursor-layer" data-testid="cursor-layer" />
      <div
        ref={logRef}
        className="visually-hidden"
        role="log"
        aria-label="커서 옆의 글"
      />
    </>
  );
}
