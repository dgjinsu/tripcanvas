// 내 커서와 끄는 핀 위치를 접속 상태로 보낸다. 문서에는 쓰지 않는다.
import type { LatLng, MapView, Point } from "../map/mapView";
import type { PinLayerCallbacks } from "../map/pinMarkers";
import type { PresenceCursor, PresenceDrag } from "./awareness";
import { throttle } from "./throttle";

/** 커서와 끄는 위치, 커서 옆의 글을 합쳐 기기마다 초당 최대 20번 보낸다(결정 0016) */
export const PRESENCE_HZ = 20;

/** 포인터가 바꾸는 필드. 바뀐 것만 담아 한 번에 보낸다 */
export interface PointerFields {
  cursor?: PresenceCursor | null;
  drag?: PresenceDrag | null;
  chat?: string | null;
}

/** 핀을 끄는 동안의 위치 보내기 */
export interface DragPresence {
  /** 끄는 중. 커서와 함께 보낸다 */
  move(pinId: string, latlng: LatLng): void;
  /**
   * 끌기를 마친다. 기다리던 위치를 버리고 drag를 null로 보낸다.
   * 손을 뗄 때는 문서에 먼저 쓰고 그다음 부른다. 취소할 때도 꼭 부른다.
   * 안 부르면 다른 화면에 흐린 핀이 이 기기가 나갈 때까지 남는다.
   */
  end(): void;
}

/** 커서 채팅 보내기(결정 0056) */
export interface ChatPresence {
  /** 커서 옆의 글. 커서와 함께 보낸다. null이면 지운다 */
  say: (text: string | null) => void;
  /** 지금 지도 위에 있는 포인터의 자리. 커서를 쉬는 중이어도 준다. 지도 밖이면 null이다 */
  at: () => Point | null;
}

export interface MapPresence extends DragPresence, ChatPresence {
  /**
   * 앱이 카카오에서 받은 자리로 지도를 옮긴다. 지도가 멈추고 포인터가 REST_PX만큼 움직일 때까지 커서를 비운다.
   * 멈춘 포인터의 커서가 저절로 다시 나가면, 보는 지도(view)와 견줘 카카오 좌표를 계산할 수 있다(결정 0048).
   */
  rest: () => void;
}

export interface LocalPointer extends MapPresence {
  /** 그만 보낸다. 보낸 커서와 drag, 글이 있으면 바로 null로 보낸다 */
  stop(): void;
}

/** 쉬던 커서는 포인터가 이만큼 움직여야 다시 보낸다(px). 거의 멈춘 포인터는 화면 위치를 짐작할 수 있다 */
export const REST_PX = 24;
/** 지도가 이만큼 움직이지 않으면 멈춘 것으로 본다(ms) */
export const REST_QUIET_MS = 300;

/**
 * 내 커서와 끄는 핀 위치를 보낸다(결정 0011, 0016).
 * - 포인터가 움직이면 커서를 위도·경도로 보낸다.
 * - 사람이 지도를 움직이고 포인터는 멈춰 있으면 포인터 아래 위도·경도를 다시 보낸다.
 *   앱이 카카오에서 받은 자리로 지도를 옮기면 커서를 비운다(rest).
 * - 포인터가 area를 떠나면 커서를 null로 보낸다. 탭이 가려지면 바로 보낸다.
 * - 커서와 drag, 글은 한 제한기를 거쳐 바뀐 것만 한 번에 보낸다. 합쳐 초당 hz번까지다.
 *   보낼 때의 지도 상태로 위도·경도를 계산한다. 그사이 지도가 움직였어도 포인터 아래 장소가 맞다.
 */
export function startLocalPointer(options: {
  map: MapView;
  send: (fields: PointerFields) => void;
  /**
   * 포인터를 받는 상자. 지도 상자와 그 위 층(커서 층 등)을 감싼다. 기본은 지도 상자다.
   * 지도 위 층에 올라가도 지도를 떠난 것으로 보지 않는다.
   */
  area?: HTMLElement;
  hz?: number;
  /** 보낸 시각. 받는 쪽이 지연을 잴 때 쓰므로 벽시계(Date.now)다 */
  now?: () => number;
}): LocalPointer {
  const { map, send } = options;
  const area = options.area ?? map.container;
  const hz = options.hz ?? PRESENCE_HZ;
  const now = options.now ?? Date.now;
  let pointer: Point | null = null;
  /** 지도 위에 있는 포인터. 커서를 쉬는 중에도 있다. 남에게 보내지 않는다 */
  let over: Point | null = null;
  /** 지도 상자 안에서 마지막으로 본 포인터. 떠나도 남는다 */
  let lastPoint: Point | null = null;
  /** 커서를 쉬는 중이다. from에서 REST_PX만큼 움직여야 끝난다 */
  let resting: { from: Point | null } | null = null;
  let quietTimer: ReturnType<typeof setTimeout> | null = null;
  let cursorShown = false;
  let drag: PresenceDrag | null = null;
  let sentDrag: PresenceDrag | null = null;
  let chat: string | null = null;
  let sentChat: string | null = null;
  let stopped = false;

  const flush = () => {
    const fields: PointerFields = {};
    if (pointer) {
      fields.cursor = { ...map.toLatLng(pointer), t: now() };
    } else if (cursorShown) {
      fields.cursor = null;
    }
    if (drag !== sentDrag) {
      fields.drag = drag;
    }
    if (chat !== sentChat) {
      fields.chat = chat;
    }
    if (Object.keys(fields).length === 0) {
      return;
    }
    if (fields.cursor !== undefined) {
      cursorShown = fields.cursor !== null;
    }
    sentDrag = drag;
    sentChat = chat;
    send(fields);
  };

  const schedule = throttle(1000 / hz, flush);
  const flushNow = () => {
    schedule.cancel();
    flush();
  };

  const clearQuiet = () => {
    if (quietTimer !== null) {
      clearTimeout(quietTimer);
      quietTimer = null;
    }
  };
  /** 지도가 멈추기를 처음부터 다시 기다린다 */
  const waitQuiet = () => {
    clearQuiet();
    quietTimer = setTimeout(() => {
      quietTimer = null;
    }, REST_QUIET_MS);
  };

  const onMove = (event: PointerEvent) => {
    const rect = map.container.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    lastPoint = point;
    over = point;
    if (resting) {
      const from = (resting.from ??= point);
      const moved = Math.hypot(point.x - from.x, point.y - from.y);
      if (quietTimer !== null || moved < REST_PX) {
        return;
      }
      resting = null;
    }
    pointer = point;
    schedule();
  };

  // 떠날 때도 제한기를 거친다. 남은 박자 안에 돌아오면 null은 나가지 않는다.
  const onLeave = () => {
    pointer = null;
    over = null;
    schedule();
  };

  const onVisibility = () => {
    if (document.visibilityState === "hidden") {
      // 가려진 탭은 타이머가 늦어진다. 바로 보낸다.
      pointer = null;
      over = null;
      chat = null;
      flushNow();
    }
  };

  // 지도를 끌거나 확대하면 포인터가 가만히 있어도 그 아래 장소가 바뀐다.
  const offView = map.onViewChange(() => {
    if (quietTimer !== null) {
      waitQuiet();
    }
    if (pointer) {
      schedule();
    }
  });

  // 지도 라이브러리 안쪽 요소가 이벤트를 먹을 수 있어 캡처 단계에서 받는다.
  const capture = { capture: true };
  area.addEventListener("pointermove", onMove, capture);
  area.addEventListener("pointerleave", onLeave);
  document.addEventListener("visibilitychange", onVisibility);

  return {
    move(pinId, latlng) {
      if (stopped) {
        return;
      }
      drag = { pinId, lat: latlng.lat, lng: latlng.lng };
      schedule();
    },
    end() {
      if (stopped || (drag === null && sentDrag === null)) {
        return;
      }
      drag = null;
      if (document.visibilityState === "hidden") {
        // 앱을 바꾸다 끌기가 취소되면 가려진 뒤에 온다. 타이머가 멈추기 전에 바로 보낸다.
        flushNow();
      } else {
        schedule();
      }
    },
    rest() {
      if (stopped) {
        return;
      }
      resting = { from: lastPoint };
      waitQuiet();
      if (pointer) {
        pointer = null;
        schedule();
      }
    },
    say(text) {
      if (stopped || text === chat) {
        return;
      }
      chat = text;
      schedule();
    },
    at: () => over,
    stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      clearQuiet();
      offView();
      area.removeEventListener("pointermove", onMove, capture);
      area.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      pointer = null;
      over = null;
      drag = null;
      chat = null;
      flushNow();
    },
  };
}

/**
 * 핀 층의 끌기 콜백을 접속 상태에 잇는다. 순서를 여기서 지킨다.
 * - 끄는 동안: 접속 상태로만 보낸다.
 * - 손을 뗄 때: commit으로 문서에 한 번 쓰고, 그다음 drag를 null로 보낸다.
 *   받는 쪽이 옛 위치로 잠깐 돌아가는 일을 막는다.
 * - 취소할 때: 문서에 쓰지 않고 drag만 null로 보낸다.
 * commit은 썼으면 true, 쓰지 않았으면(없는 핀 등) false를 돌려준다.
 */
export function pinDragHandlers(
  drag: DragPresence,
  commit: (pinId: string, latlng: LatLng) => boolean,
): Required<
  Pick<PinLayerCallbacks, "onDragMove" | "onDragEnd" | "onDragCancel">
> {
  return {
    onDragMove: (pinId, latlng) => drag.move(pinId, latlng),
    onDragEnd: (pinId, latlng) => {
      try {
        return commit(pinId, latlng);
      } finally {
        // 쓰다가 예외가 나도 다른 화면에 흐린 핀이 남지 않게 한다.
        drag.end();
      }
    },
    onDragCancel: () => drag.end(),
  };
}
