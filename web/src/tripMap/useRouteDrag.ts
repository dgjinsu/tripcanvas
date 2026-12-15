import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  findDropTarget,
  sameDropTarget,
  type RouteDropTarget,
} from "./routeDrag";

/** 이만큼 움직여야 끌기로 본다. 지도 핀과 같다 */
const DRAG_THRESHOLD_PX = 4;

export interface RouteDrag {
  pinId: string;
  label: string;
  /** 포인터의 화면 좌표. 끄는 이름표를 그린다 */
  x: number;
  y: number;
  target: RouteDropTarget | null;
}

interface Pending {
  pointerId: number;
  startX: number;
  startY: number;
  pinId: string;
  label: string;
  moving: boolean;
  /** 창에 단 이벤트를 뗀다 */
  off: () => void;
}

export interface GripHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}

/**
 * 동선 줄 끌기. 끄는 동안은 이 화면의 상태로만 두고 문서에 쓰지 않는다.
 * 손을 떼면 `onDrop`을 한 번 부른다. Esc를 누르거나 브라우저가 취소하면 부르지 않는다.
 *
 * 누른 뒤의 이벤트는 손잡이가 아니라 창에서 받는다. 끄는 사이 남이 그 줄을 옮기거나 지워
 * 손잡이가 사라져도 끌기가 이어지고, 손을 떼면 끝난다.
 */
export function useRouteDrag(
  onDrop: (pinId: string, target: RouteDropTarget) => void,
): {
  drag: RouteDrag | null;
  grip: (pinId: string, label: string) => GripHandlers;
} {
  const [drag, setDrag] = useState<RouteDrag | null>(null);
  const pending = useRef<Pending | null>(null);
  const onDropRef = useRef(onDrop);
  useEffect(() => {
    onDropRef.current = onDrop;
  });

  const cancel = useCallback(() => {
    pending.current?.off();
    pending.current = null;
    setDrag(null);
  }, []);

  // 화면을 닫으면 창에 단 이벤트를 뗀다.
  useEffect(() => () => pending.current?.off(), []);

  const grip = useCallback(
    (pinId: string, label: string): GripHandlers => ({
      onPointerDown(event) {
        if (event.button !== 0 || pending.current) {
          return;
        }
        event.preventDefault();
        const element = event.currentTarget;
        // preventDefault가 누르기의 포커스도 막는다. 누른 뒤 화살표로 옮길 수 있게 직접 준다.
        element.focus({ preventScroll: true });
        const doc = element.ownerDocument;
        const win = doc.defaultView ?? window;
        const pointerId = event.pointerId;
        // 창 밖으로 나가도 이벤트를 받게 잡는다. 손잡이가 사라지면 풀리지만 창에서 계속 받는다.
        element.setPointerCapture?.(pointerId);

        const onMove = (e: PointerEvent) => {
          const current = pending.current;
          if (!current || e.pointerId !== pointerId) {
            return;
          }
          const moved = Math.hypot(
            e.clientX - current.startX,
            e.clientY - current.startY,
          );
          if (!current.moving && moved < DRAG_THRESHOLD_PX) {
            return;
          }
          current.moving = true;
          const target = findDropTarget(doc, e.clientX, e.clientY, pinId);
          setDrag((prev) =>
            prev &&
            prev.x === e.clientX &&
            prev.y === e.clientY &&
            sameDropTarget(prev.target, target)
              ? prev
              : { pinId, label, x: e.clientX, y: e.clientY, target },
          );
        };
        const onUp = (e: PointerEvent) => {
          const current = pending.current;
          if (!current || e.pointerId !== pointerId) {
            return;
          }
          cancel();
          if (!current.moving) {
            return;
          }
          const target = findDropTarget(doc, e.clientX, e.clientY, pinId);
          if (target) {
            onDropRef.current(pinId, target);
          }
        };
        const onCancel = (e: PointerEvent) => {
          if (pending.current && e.pointerId === pointerId) {
            cancel();
          }
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.key === "Escape" && pending.current) {
            e.preventDefault();
            e.stopPropagation();
            cancel();
          }
        };
        win.addEventListener("pointermove", onMove);
        win.addEventListener("pointerup", onUp);
        win.addEventListener("pointercancel", onCancel);
        // 캡처 단계에서 받아 막는다. 그래야 Esc가 열린 카드를 함께 닫지 않는다.
        win.addEventListener("keydown", onKey, true);
        pending.current = {
          pointerId,
          startX: event.clientX,
          startY: event.clientY,
          pinId,
          label,
          moving: false,
          off: () => {
            win.removeEventListener("pointermove", onMove);
            win.removeEventListener("pointerup", onUp);
            win.removeEventListener("pointercancel", onCancel);
            win.removeEventListener("keydown", onKey, true);
          },
        };
      },
    }),
    [cancel],
  );

  return { drag, grip };
}
