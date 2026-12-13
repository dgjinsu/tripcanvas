// 내 커서를 위도·경도로 바꿔 접속 상태로 보낸다.
import type { MapView, Point } from "./map/mapView";
import { throttle, type CursorState } from "./presence";

export function startLocalCursor(options: {
  map: MapView;
  hz: number;
  send: (cursor: CursorState) => void;
}): { stop: () => void; current: () => CursorState } {
  const { map, hz, send } = options;
  let pointer: Point | null = null;
  let current: CursorState = null;

  // 보낼 때의 지도 상태로 위도·경도를 계산한다. 그사이 지도가 움직였어도 포인터 아래 장소가 맞다.
  const sendThrottled = throttle(1000 / hz, () => {
    if (!pointer) return;
    current = { ...map.toLatLng(pointer), t: Date.now() };
    send(current);
  });

  const onMove = (event: PointerEvent) => {
    const rect = map.container.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    sendThrottled();
  };

  const onLeave = () => {
    pointer = null;
    current = null;
    sendThrottled.cancel();
    send(null);
  };

  // 지도를 끌거나 확대하면 포인터가 가만히 있어도 그 아래 장소가 바뀐다.
  const offView = map.onViewChange(() => {
    if (pointer) sendThrottled();
  });

  // 카카오맵 안쪽 요소가 이벤트를 먹을 수 있어 캡처 단계에서 받는다.
  map.container.addEventListener("pointermove", onMove, { capture: true });
  map.container.addEventListener("pointerleave", onLeave);

  return {
    current: () => current,
    stop: () => {
      sendThrottled.cancel();
      offView();
      map.container.removeEventListener("pointermove", onMove, { capture: true });
      map.container.removeEventListener("pointerleave", onLeave);
    },
  };
}
