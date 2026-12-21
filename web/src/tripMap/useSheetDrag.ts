import { useRef, useState, type PointerEvent } from "react";
import {
  dragSheetHeight,
  sheetHeights,
  snapSheet,
  type SheetSize,
} from "./mobileSheet";

interface Gesture {
  pointerId: number;
  startY: number;
  startHeight: number;
  lastY: number;
  lastTime: number;
  velocity: number;
}

export interface SheetDrag {
  /** 끄는 동안의 높이(px). 끌지 않으면 null이고 CSS가 정한다 */
  height: number | null;
  handlers: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerMove: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: (event: PointerEvent<HTMLElement>) => void;
    onPointerCancel: (event: PointerEvent<HTMLElement>) => void;
  };
}

/**
 * 아래 시트 손잡이 끌기(F-10). 끄는 동안의 높이는 이 화면에만 두고, 손을 떼면 접거나 편다.
 * 시트 높이는 화면 상태다. 문서와 접속 상태에 쓰지 않는다.
 */
export function useSheetDrag(
  size: SheetSize,
  onSize: (size: SheetSize) => void,
  /** 지도 위 상태 띠의 아래 끝(px). 띠가 없으면 0이다 */
  statusBottom: number,
): SheetDrag {
  const gesture = useRef<Gesture | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  const end = (event: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const g = gesture.current;
    if (!g || g.pointerId !== event.pointerId) {
      return;
    }
    gesture.current = null;
    setHeight(null);
    if (!cancelled) {
      onSize(
        snapSheet(
          size,
          event.clientY - g.startY,
          g.velocity,
          sheetHeights(window.innerHeight, statusBottom),
        ),
      );
    }
  };

  return {
    height,
    handlers: {
      onPointerDown: (event) => {
        if (event.button !== 0) {
          return;
        }
        const sheet = event.currentTarget.closest<HTMLElement>("[data-sheet]");
        const heights = sheetHeights(window.innerHeight, statusBottom);
        gesture.current = {
          pointerId: event.pointerId,
          startY: event.clientY,
          startHeight: sheet?.getBoundingClientRect().height || heights[size],
          lastY: event.clientY,
          lastTime: event.timeStamp,
          velocity: 0,
        };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      },
      onPointerMove: (event) => {
        const g = gesture.current;
        if (!g || g.pointerId !== event.pointerId) {
          return;
        }
        const dt = event.timeStamp - g.lastTime;
        if (dt > 0) {
          g.velocity = (event.clientY - g.lastY) / dt;
        }
        g.lastY = event.clientY;
        g.lastTime = event.timeStamp;
        setHeight(
          dragSheetHeight(
            g.startHeight,
            event.clientY - g.startY,
            sheetHeights(window.innerHeight, statusBottom),
          ),
        );
      },
      onPointerUp: (event) => end(event, false),
      onPointerCancel: (event) => end(event, true),
    },
  };
}
