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
  /** 끌기를 시작할 때 후보였다. 확정 장소만 끄는 목록에서는 늘 false다 */
  fromCandidate: boolean;
}

interface Pending {
  pointerId: number;
  startX: number;
  startY: number;
  /** 마지막 포인터 자리 */
  x: number;
  y: number;
  pinId: string;
  label: string;
  moving: boolean;
  /** 창에 단 이벤트를 뗀다 */
  off: () => void;
}

/** 끌기를 시작한 자리 */
type DragStart = "grip" | "card";

export interface GripHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}

type GripFactory = (
  pinId: string,
  label: string,
  fromCandidate?: boolean,
) => GripHandlers;

/** 카드 안에서 눌러도 끌기를 시작하는 단추. 장소를 여는 단추에 붙인다 */
export const CARD_MAIN = "data-card-main";

/** 카드를 끌어 놓은 직후의 click을 한 번 삼킨다. 놓자마자 장소 카드가 열리지 않게 한다 */
function swallowClick(win: Window) {
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  win.addEventListener("click", stop, { capture: true, once: true });
  win.setTimeout(() => win.removeEventListener("click", stop, true), 0);
}

/**
 * 동선 줄 끌기. 끄는 동안은 이 화면의 상태로만 두고 문서에 쓰지 않는다.
 * 손을 떼면 `onDrop`을 한 번 부른다. Esc를 누르거나 브라우저가 취소하면 부르지 않는다.
 *
 * 누른 뒤의 이벤트는 손잡이가 아니라 창에서 받는다. 끄는 사이 남이 그 줄을 옮기거나 지워
 * 손잡이가 사라져도 끌기가 이어지고, 손을 떼면 끝난다.
 */
export function useRouteDrag(
  onDrop: (
    pinId: string,
    target: RouteDropTarget,
    fromCandidate: boolean,
  ) => void,
): {
  drag: RouteDrag | null;
  /** 손잡이. 마우스, 손가락, 펜으로 끈다 */
  grip: GripFactory;
  /** 카드 전체(보드 보기). 마우스로만 끈다. 손가락은 카드 위에서 목록을 민다 */
  card: GripFactory;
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

  const handlers = useCallback(
    (
      pinId: string,
      label: string,
      from: DragStart,
      fromCandidate: boolean,
    ): GripHandlers => ({
      onPointerDown(event) {
        if (event.button !== 0 || pending.current) {
          return;
        }
        const element = event.currentTarget;
        if (from === "card") {
          // 손잡이와 다시 찾기 단추는 제 일을 한다.
          const button = (event.target as Element).closest("button");
          if (
            event.pointerType !== "mouse" ||
            (button && !button.hasAttribute(CARD_MAIN))
          ) {
            return;
          }
        } else {
          event.preventDefault();
          // preventDefault가 누르기의 포커스도 막는다. 누른 뒤 화살표로 옮길 수 있게 직접 준다.
          element.focus({ preventScroll: true });
        }
        const doc = element.ownerDocument;
        const win = doc.defaultView ?? window;
        const pointerId = event.pointerId;
        // 창 밖으로 나가도 이벤트를 받게 잡는다. 손잡이가 사라지면 풀리지만 창에서 계속 받는다.
        // 카드는 끌기로 정해진 뒤에 잡는다. 먼저 잡으면 카드 안 단추가 누르기(click)를 받지 못한다.
        const capture = () => {
          if (element.isConnected) {
            element.setPointerCapture?.(pointerId);
          }
        };
        if (from === "grip") {
          capture();
        }

        const update = (x: number, y: number) => {
          const target = findDropTarget(doc, x, y, pinId);
          setDrag((prev) =>
            prev &&
            prev.x === x &&
            prev.y === y &&
            sameDropTarget(prev.target, target)
              ? prev
              : { pinId, label, x, y, target, fromCandidate },
          );
        };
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
          if (!current.moving) {
            current.moving = true;
            if (from === "card") {
              capture();
            }
          }
          current.x = e.clientX;
          current.y = e.clientY;
          update(e.clientX, e.clientY);
        };
        // 포인터가 멈춰 있어도 목록이 밀리면 그 아래 줄이 바뀐다.
        const onScroll = () => {
          const current = pending.current;
          if (current?.moving) {
            update(current.x, current.y);
          }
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
          if (from === "card") {
            swallowClick(win);
          }
          const target = findDropTarget(doc, e.clientX, e.clientY, pinId);
          if (target) {
            onDropRef.current(pinId, target, fromCandidate);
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
        win.addEventListener("scroll", onScroll, true);
        pending.current = {
          pointerId,
          startX: event.clientX,
          startY: event.clientY,
          pinId,
          label,
          x: event.clientX,
          y: event.clientY,
          moving: false,
          off: () => {
            win.removeEventListener("pointermove", onMove);
            win.removeEventListener("pointerup", onUp);
            win.removeEventListener("pointercancel", onCancel);
            win.removeEventListener("keydown", onKey, true);
            win.removeEventListener("scroll", onScroll, true);
          },
        };
      },
    }),
    [cancel],
  );
  const grip = useCallback(
    (pinId: string, label: string, fromCandidate = false) =>
      handlers(pinId, label, "grip", fromCandidate),
    [handlers],
  );
  const card = useCallback(
    (pinId: string, label: string, fromCandidate = false) =>
      handlers(pinId, label, "card", fromCandidate),
    [handlers],
  );

  return { drag, grip, card };
}
