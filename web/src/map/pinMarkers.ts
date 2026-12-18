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

/** 목록에서 이어 보이는 핀의 클래스(결정 0073) */
export const LINKED_CLASS = "map-pin--linked";

/** 마우스로 누른 초점은 잇지 않는다. 키보드로 온 초점만 본다 */
function keyboardFocus(element: Element): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

/** 이만큼 움직여야 끌기로 본다. 그보다 적으면 누르기(고르기)다 */
export const PIN_DRAG_THRESHOLD_PX = 4;

export interface PinLayerCallbacks {
  /** 핀을 눌렀다(끌지 않고) */
  onSelect?: (id: string) => void;
  /** 끌기를 시작했다 */
  onDragStart?: (id: string) => void;
  /** 끄는 중. 지금 핀 기준점의 위도·경도다 */
  onDragMove?: (id: string, latlng: LatLng) => void;
  /**
   * 손을 뗐다. 여기서 한 번만 문서에 쓴다.
   * 썼으면 true를 돌려준다. 다음 update가 새 위치를 줄 때까지 핀은 놓은 자리에 있다.
   * 쓰지 않았으면(없는 핀, 범위 밖 위치 등) false를 돌려준다. 핀이 문서 위치로 바로 돌아간다.
   */
  onDragEnd?: (id: string, latlng: LatLng) => boolean;
  /**
   * 끌기가 취소됐다. 브라우저가 취소했거나, 포인터 잡기를 잃었거나, 끄는 중에 핀이 사라졌거나
   * 끌 수 없게 바뀌었다. 핀은 문서 위치로 돌아간다. 문서에는 쓰지 않는다
   */
  onDragCancel?: (id: string) => void;
  /**
   * 마우스를 올리거나 키보드 초점이 왔다(`on`이 true), 또는 벗어났다.
   * 왼쪽 목록에서 그 줄을 칠하는 데 쓴다(결정 0073). 손가락으로 누른 것은 알리지 않는다.
   */
  onHover?: (id: string, on: boolean) => void;
}

export interface PinLayer {
  update(pins: readonly PinView[]): void;
  /** 누르고 있는 핀. 아직 끌기로 정해지지 않았어도 준다. 없으면 null */
  pressedId(): string | null;
  /**
   * 목록에서 이어 보이는 핀. 이름표를 띄우고 다른 핀 위로 올린다(결정 0073).
   * 뷰 모델을 다시 만들지 않고 요소의 클래스만 바꾼다. 없는 핀이면 그 핀이 생길 때 붙인다.
   */
  setLinked(id: string | null): void;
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
  let linked: string | null = null;

  /** renderPin이 클래스를 다시 쓰므로 그릴 때마다 붙인다 */
  const markLinked = (entry: Entry) => {
    entry.element.classList.toggle(LINKED_CLASS, entry.view.id === linked);
  };

  const containerPoint = (event: PointerEvent): Point => {
    const rect = map.container.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  /** 마커를 문서 위치(마지막 update의 position)에 맞춘다 */
  const resync = (entry: Entry) => {
    if (!sameLatLng(entry.placed, entry.view.position)) {
      entry.marker.setPosition(entry.view.position);
      entry.placed = entry.view.position;
    }
  };

  /** 어느 길로 끝나든 지도 끌기를 돌려주고 포인터 잡기를 푼다 */
  const finishDrag = (entry: Entry) => {
    const current = drag;
    drag = null;
    map.setDraggable(true);
    if (current) {
      try {
        entry.element.releasePointerCapture(current.pointerId);
      } catch {
        // 이미 풀렸다.
      }
    }
    return current;
  };

  const cancelDrag = (entry: Entry) => {
    const current = finishDrag(entry);
    resync(entry);
    if (current?.moving) {
      // 손을 뗄 때 따라오는 click을 고르기로 보지 않는다.
      entry.swallowClick = true;
      callbacks().onDragCancel?.(current.id);
    }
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
      if (event.buttons === 0) {
        // 떼는 것을 놓쳤다(창 포커스를 잃는 등). 버튼 없이 지나가는 포인터로 핀을 끌지 않는다.
        cancelDrag(entry);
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
      const done = finishDrag(entry);
      if (!done?.moving) {
        // 누르기였다. 누르는 동안 온 문서 위치가 있으면 맞춘다.
        resync(entry);
        return;
      }
      entry.swallowClick = true;
      // true가 아니면 쓰지 않은 것으로 본다. 핀이 문서에 없는 자리에 남지 않게 한다.
      if (callbacks().onDragEnd?.(id, done.latlng) !== true) {
        resync(entry);
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (drag?.id === id && drag.pointerId === event.pointerId) {
        cancelDrag(entry);
      }
    };

    // 마우스만 본다. 손가락으로 누르면 pointerenter가 오지만 떼어도 pointerleave가 늦게 오거나 오지 않는다.
    const onPointerEnter = (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        hovered = true;
        report();
      }
    };
    const onPointerLeave = (event: PointerEvent) => {
      if (event.pointerType === "mouse") {
        hovered = false;
        report();
      }
    };
    const onFocus = () => {
      focused = keyboardFocus(element);
      report();
    };
    const onBlur = () => {
      focused = false;
      report();
    };
    let hovered = false;
    let focused = false;
    let reported = false;
    const report = () => {
      const on = hovered || focused;
      if (on !== reported) {
        reported = on;
        callbacks().onHover?.(id, on);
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
    element.addEventListener("lostpointercapture", onPointerCancel);
    element.addEventListener("click", onClick);
    element.addEventListener("pointerenter", onPointerEnter);
    element.addEventListener("pointerleave", onPointerLeave);
    element.addEventListener("focus", onFocus);
    element.addEventListener("blur", onBlur);
    entry.off = () => {
      if (reported) {
        // 올린 채로 핀이 사라졌다. 목록의 줄을 칠한 채 두지 않는다.
        reported = false;
        callbacks().onHover?.(id, false);
      }
      element.removeEventListener("pointerenter", onPointerEnter);
      element.removeEventListener("pointerleave", onPointerLeave);
      element.removeEventListener("focus", onFocus);
      element.removeEventListener("blur", onBlur);
      element.removeEventListener("pointerdown", onPointerDown);
      element.removeEventListener("pointermove", onPointerMove);
      element.removeEventListener("pointerup", onPointerUp);
      element.removeEventListener("pointercancel", onPointerCancel);
      element.removeEventListener("lostpointercapture", onPointerCancel);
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
          markLinked(created);
          entries.set(pin.id, created);
          continue;
        }

        if (!samePinLook(entry.view, pin)) {
          renderPin(entry.element, pin);
        }
        entry.view = pin;
        markLinked(entry);
        if (!pin.draggable && drag?.id === pin.id) {
          // 끄는 도중 끌 수 없게 바뀌었다(권한이 바뀌었거나 카카오 핀이 됐다).
          cancelDrag(entry);
        }
        // 내가 끄는 핀은 손을 뗄 때까지 내 포인터를 따른다. 누르기만 한 핀은 문서 위치를 따른다.
        if (!(drag?.id === pin.id && drag.moving)) {
          resync(entry);
        }
      }
    },

    pressedId: () => drag?.id ?? null,
    setLinked(id) {
      if (id === linked) {
        return;
      }
      linked = id;
      for (const entry of entries.values()) {
        markLinked(entry);
      }
    },

    destroy() {
      for (const entry of [...entries.values()]) {
        remove(entry);
      }
    },
  };
}
