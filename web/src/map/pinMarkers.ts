// 핀 뷰 모델을 받아 지도 어댑터의 addMarker로 그린다. 끌기와 고르기는 콜백으로만 알린다.
// 이 층은 문서도 접속 상태도 쓰지 않는다. 끄는 동안의 위치는 부르는 쪽이 접속 상태로 보내고,
// 손을 뗄 때(onDragEnd) 한 번만 문서에 쓴다(docs/realtime.md).
import {
  sameLatLng,
  type LatLng,
  type MapView,
  type MarkerHandle,
  type Point,
} from "./mapView";
import { renderPin, samePinLook, type PinView } from "./pinView";

/** 이만큼 움직여야 끌기로 본다. 그보다 적으면 누르기(고르기)다 */
export const PIN_DRAG_THRESHOLD_PX = 4;

export interface PinLayerCallbacks {
  /** 핀을 눌렀다(끌지 않고) */
  onSelect?: (id: string) => void;
  /** 끌기를 시작했다 */
  onDragStart?: (id: string) => void;
  /** 끄는 중. 지금 핀 기준점의 위도·경도다 */
  onDragMove?: (id: string, latlng: LatLng) => void;
  /** 손을 뗐다. 여기서 한 번만 문서에 쓴다 */
  onDragEnd?: (id: string, latlng: LatLng) => void;
  /** 브라우저가 끌기를 취소했거나 끄는 중에 핀이 사라졌다. 핀은 원래 자리로 돌아간다 */
  onDragCancel?: (id: string) => void;
}

export interface PinLayer {
  update(pins: readonly PinView[]): void;
  destroy(): void;
}

interface Entry {
  view: PinView;
  element: HTMLButtonElement;
  marker: MarkerHandle;
  /** 마커가 지금 놓인 자리 */
  placed: LatLng;
  /** 끈 뒤 따라오는 click을 고르기로 보지 않는다 */
  swallowClick: boolean;
  off: () => void;
}

interface Drag {
  id: string;
  pointerId: number;
  start: Point;
  /** 포인터와 핀 기준점의 차이. 잡은 자리가 핀 끝에서 튀지 않게 한다 */
  grab: Point;
  moving: boolean;
  latlng: LatLng;
}

export function createPinLayer(
  map: MapView,
  callbacks: () => PinLayerCallbacks,
): PinLayer {
  const entries = new Map<string, Entry>();
  let drag: Drag | null = null;

  const containerPoint = (event: PointerEvent): Point => {
    const rect = map.container.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const finishDrag = (entry: Entry | undefined, event: PointerEvent | null) => {
    const current = drag;
    drag = null;
    map.setDraggable(true);
    if (entry && event) {
      try {
        entry.element.releasePointerCapture(event.pointerId);
      } catch {
        // 이미 풀렸다.
      }
    }
    return current;
  };

  const cancelDrag = (entry: Entry | undefined) => {
    const current = finishDrag(entry, null);
    if (!current?.moving) {
      return;
    }
    if (entry) {
      entry.marker.setPosition(entry.view.position);
      entry.placed = entry.view.position;
    }
    callbacks().onDragCancel?.(current.id);
  };

  const attach = (entry: Entry) => {
    const { element } = entry;
    const id = entry.view.id;

    const onPointerDown = (event: PointerEvent) => {
      // 손가락으로 끌면 click이 오지 않아 표시가 남을 수 있다. 새로 누르면 지운다.
      entry.swallowClick = false;
      if (!entry.view.draggable || drag !== null) {
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      event.stopPropagation();
      const point = containerPoint(event);
      const anchor = map.toPoint(entry.placed);
      drag = {
        id,
        pointerId: event.pointerId,
        start: point,
        grab: { x: point.x - anchor.x, y: point.y - anchor.y },
        moving: false,
        latlng: entry.placed,
      };
      map.setDraggable(false);
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // 포인터 잡기를 못 해도 요소 위에서는 끌 수 있다.
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (drag?.id !== id || drag.pointerId !== event.pointerId) {
        return;
      }
      const point = containerPoint(event);
      if (!drag.moving) {
        const distance = Math.hypot(
          point.x - drag.start.x,
          point.y - drag.start.y,
        );
        if (distance < PIN_DRAG_THRESHOLD_PX) {
          return;
        }
        drag.moving = true;
        callbacks().onDragStart?.(id);
      }
      const latlng = map.toLatLng({
        x: point.x - drag.grab.x,
        y: point.y - drag.grab.y,
      });
      drag.latlng = latlng;
      entry.marker.setPosition(latlng);
      entry.placed = latlng;
      callbacks().onDragMove?.(id, latlng);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (drag?.id !== id || drag.pointerId !== event.pointerId) {
        return;
      }
      const done = finishDrag(entry, event);
      if (done?.moving) {
        entry.swallowClick = true;
        callbacks().onDragEnd?.(id, done.latlng);
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (drag?.id === id && drag.pointerId === event.pointerId) {
        cancelDrag(entry);
      }
    };

    const onClick = () => {
      if (entry.swallowClick) {
        entry.swallowClick = false;
        return;
      }
      callbacks().onSelect?.(id);
    };

    element.addEventListener("pointerdown", onPointerDown);
    element.addEventListener("pointermove", onPointerMove);
    element.addEventListener("pointerup", onPointerUp);
    element.addEventListener("pointercancel", onPointerCancel);
    element.addEventListener("click", onClick);
    entry.off = () => {
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", onPointerUp);
      element.removeEventListener("pointercancel", onPointerCancel);
      element.removeEventListener("click", onClick);
    };
  };

  const remove = (entry: Entry) => {
    if (drag?.id === entry.view.id) {
      cancelDrag(entry);
    }
    entry.off();
    entry.marker.remove();
    entries.delete(entry.view.id);
  };

  return {
    update(pins) {
      const ids = new Set(pins.map((pin) => pin.id));
      for (const entry of [...entries.values()]) {
        if (!ids.has(entry.view.id)) {
          remove(entry);
        }
      }

      for (const pin of pins) {
        const entry = entries.get(pin.id);
        if (!entry) {
          const element = document.createElement("button");
          element.type = "button";
          renderPin(element, pin);
          const created: Entry = {
            view: pin,
            element,
            marker: map.addMarker(element, pin.position),
            placed: pin.position,
            swallowClick: false,
            off: () => undefined,
          };
          attach(created);
          entries.set(pin.id, created);
          continue;
        }

        if (!samePinLook(entry.view, pin)) {
          renderPin(entry.element, pin);
        }
        entry.view = pin;
        if (!pin.draggable && drag?.id === pin.id) {
          // 끄는 도중 끌 수 없게 바뀌었다(권한이 바뀌었거나 카카오 핀이 됐다).
          cancelDrag(entry);
        }
        // 내가 끄는 핀은 손을 뗄 때까지 내 포인터를 따른다.
        if (drag?.id !== pin.id && !sameLatLng(entry.placed, pin.position)) {
          entry.marker.setPosition(pin.position);
          entry.placed = pin.position;
        }
      }
    },

    destroy() {
      for (const entry of [...entries.values()]) {
        remove(entry);
      }
    },
  };
}
