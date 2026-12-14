// 내 커서, 보는 영역, 끄는 핀 위치를 접속 상태로 보낸다. 문서에는 쓰지 않는다.
import type { LatLng, MapView, Point } from "../map/mapView";
import type {
  PresenceCursor,
  PresenceDrag,
  PresenceViewport,
} from "./awareness";
import { throttle } from "./throttle";

/** 커서와 끄는 위치는 초당 최대 20번 보낸다(결정 0016) */
export const PRESENCE_HZ = 20;

/**
 * 내 커서를 위도·경도로 보낸다(결정 0011).
 * - 포인터가 움직이면 보낸다. 초당 hz번까지.
 * - 지도가 움직이고 포인터는 멈춰 있으면 포인터 아래 위도·경도를 다시 보낸다.
 * - 포인터가 지도를 떠나거나 탭이 가려지면 null을 보낸다.
 * 끄는 함수를 돌려준다. 끌 때 커서를 보낸 적이 있으면 null을 보낸다.
 */
export function startLocalCursor(options: {
  map: MapView;
  send: (cursor: PresenceCursor | null) => void;
  hz?: number;
  /** 보낸 시각. 받는 쪽이 지연을 잴 때 쓰므로 벽시계(Date.now)다 */
  now?: () => number;
}): () => void {
  const { map, send } = options;
  const hz = options.hz ?? PRESENCE_HZ;
  const now = options.now ?? Date.now;
  let pointer: Point | null = null;
  let shown = false;

  // 보낼 때의 지도 상태로 위도·경도를 계산한다. 그사이 지도가 움직였어도 포인터 아래 장소가 맞다.
  const sendThrottled = throttle(1000 / hz, () => {
    if (!pointer) {
      return;
    }
    shown = true;
    send({ ...map.toLatLng(pointer), t: now() });
  });

  const hide = () => {
    pointer = null;
    sendThrottled.cancel();
    if (shown) {
      shown = false;
      send(null);
    }
  };

  const onMove = (event: PointerEvent) => {
    const rect = map.container.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    sendThrottled();
  };

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      hide();
    }
  };

  // 지도를 끌거나 확대하면 포인터가 가만히 있어도 그 아래 장소가 바뀐다.
  const offView = map.onViewChange(() => {
    if (pointer) {
      sendThrottled();
    }
  });

  // 지도 라이브러리 안쪽 요소가 이벤트를 먹을 수 있어 캡처 단계에서 받는다.
  const capture = { capture: true };
  map.container.addEventListener("pointermove", onMove, capture);
  map.container.addEventListener("pointerleave", hide);
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    offView();
    map.container.removeEventListener("pointermove", onMove, capture);
    map.container.removeEventListener("pointerleave", hide);
    document.removeEventListener("visibilitychange", onVisibility);
    hide();
  };
}

/** 지도가 멈출 때마다 네 꼭짓점을 보낸다. 시작할 때도 한 번 보낸다. 끄는 함수를 돌려준다 */
export function startViewportSender(options: {
  map: MapView;
  send: (viewport: PresenceViewport) => void;
}): () => void {
  const { map, send } = options;
  send(map.getCorners());
  return map.onIdle(() => send(map.getCorners()));
}

export interface DragSender {
  /** 끄는 중. 초당 hz번까지 보낸다 */
  move(pinId: string, latlng: LatLng): void;
  /**
   * 끌기를 마친다. 기다리던 위치를 버리고 null을 보낸다.
   * 손을 뗄 때는 문서에 먼저 쓰고 그다음 부른다. 받는 쪽이 옛 위치로 잠깐 돌아가는 일을 막는다.
   */
  end(): void;
}

export function createDragSender(options: {
  send: (drag: PresenceDrag | null) => void;
  hz?: number;
}): DragSender {
  const { send } = options;
  let active = false;
  const sendThrottled = throttle(
    1000 / (options.hz ?? PRESENCE_HZ),
    (drag: PresenceDrag) => {
      active = true;
      send(drag);
    },
  );
  return {
    move(pinId, latlng) {
      sendThrottled({ pinId, lat: latlng.lat, lng: latlng.lng });
    },
    end() {
      sendThrottled.cancel();
      if (active) {
        active = false;
        send(null);
      }
    },
  };
}
