// 길게 누르기를 포인터 이벤트에 잇는다. 판정은 longPress.ts의 순수 함수가 한다.
import {
  LONG_PRESS_IDLE,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  stepLongPress,
  type LongPressEvent,
  type LongPressState,
} from "./longPress";
import { MARKER_ATTRIBUTE, type Point } from "./mapView";

export interface LongPressOptions {
  delayMs?: number;
  slopPx?: number;
  /**
   * 마우스도 받을지. 기본은 받지 않는다. 마우스는 우클릭이 있고,
   * 마우스로 누른 채 가만히 있다가 지도를 끄는 사람에게 메뉴가 뜨면 안 된다.
   */
  acceptMouse?: boolean;
}

/**
 * target 안에서 길게 누르면 target 왼쪽 위 기준 좌표로 onLongPress를 부른다.
 * 핀(addMarker로 얹은 요소) 위에서 시작한 누르기는 무시한다. 떼는 함수를 돌려준다.
 */
export function attachLongPress(
  target: HTMLElement,
  onLongPress: (point: Point) => void,
  options: LongPressOptions = {},
): () => void {
  const delayMs = options.delayMs ?? LONG_PRESS_MS;
  const slopPx = options.slopPx ?? LONG_PRESS_SLOP_PX;
  let state: LongPressState = LONG_PRESS_IDLE;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const dispatch = (event: LongPressEvent) => {
    const before = state.phase;
    const step = stepLongPress(state, event, slopPx);
    const after = step.state.phase;
    state = step.state;
    if (before !== "pressing" && after === "pressing") {
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        dispatch({ type: "timeout" });
      }, delayMs);
    } else if (before === "pressing" && after !== "pressing") {
      clearTimer();
    }
    if (step.fire) {
      onLongPress(step.fire);
    }
  };

  const pointOf = (event: PointerEvent): Point => {
    const rect = target.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const accepts = (event: PointerEvent) =>
    options.acceptMouse === true || event.pointerType !== "mouse";

  const onDown = (event: PointerEvent) => {
    if (!accepts(event)) {
      return;
    }
    const onMarker =
      event.target instanceof Element &&
      event.target.closest(`[${MARKER_ATTRIBUTE}]`) !== null;
    if (onMarker) {
      // 핀 위의 손가락도 두 손가락 판정에는 센다. 위치는 쓰지 않으므로 바로 '기다림'으로 둔다.
      if (state.phase === "idle") {
        state = { phase: "waiting", pointers: [event.pointerId] };
        return;
      }
    }
    dispatch({
      type: "down",
      pointerId: event.pointerId,
      point: pointOf(event),
    });
  };
  const onMove = (event: PointerEvent) => {
    if (accepts(event)) {
      dispatch({
        type: "move",
        pointerId: event.pointerId,
        point: pointOf(event),
      });
    }
  };
  const onUp = (event: PointerEvent) => {
    if (accepts(event)) {
      dispatch({ type: "up", pointerId: event.pointerId });
    }
  };

  // 지도 라이브러리 안쪽 요소가 이벤트를 먹을 수 있어 캡처 단계에서 받는다.
  const capture = { capture: true };
  target.addEventListener("pointerdown", onDown, capture);
  target.addEventListener("pointermove", onMove, capture);
  target.addEventListener("pointerup", onUp, capture);
  target.addEventListener("pointercancel", onUp, capture);
  target.addEventListener("pointerleave", onUp);

  return () => {
    clearTimer();
    state = LONG_PRESS_IDLE;
    target.removeEventListener("pointerdown", onDown, capture);
    target.removeEventListener("pointermove", onMove, capture);
    target.removeEventListener("pointerup", onUp, capture);
    target.removeEventListener("pointercancel", onUp, capture);
    target.removeEventListener("pointerleave", onUp);
  };
}
