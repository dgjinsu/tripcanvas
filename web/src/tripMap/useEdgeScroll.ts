import { useEffect, useRef, type RefObject } from "react";
import { edgeScroll } from "./boardViews";

/** 세로로 미는 칸에 붙이는 속성 */
export const SCROLL_COLUMN = "data-board-scroll";

/**
 * 끄는 동안 포인터가 가장자리에 있으면 보드를 좌우로, 그 아래 칸을 위아래로 민다.
 * 화면 밖의 Day에도 놓을 수 있게 한다. `point`가 null이면 아무것도 하지 않는다.
 */
export function useEdgeScroll(
  boardRef: RefObject<HTMLElement | null>,
  point: { x: number; y: number } | null,
) {
  const last = useRef(point);
  useEffect(() => {
    last.current = point;
  }, [point]);

  const active = point !== null;
  useEffect(() => {
    if (!active) {
      return;
    }
    let frame = 0;
    const tick = () => {
      const board = boardRef.current;
      const at = last.current;
      if (board && at) {
        const box = board.getBoundingClientRect();
        if (at.y >= box.top && at.y <= box.bottom) {
          const dx = edgeScroll(at.x, box.left, box.right);
          if (dx !== 0) {
            board.scrollLeft += dx;
          }
        }
        for (const column of board.querySelectorAll(`[${SCROLL_COLUMN}]`)) {
          const rect = column.getBoundingClientRect();
          if (at.x >= rect.left && at.x <= rect.right) {
            const dy = edgeScroll(at.y, rect.top, rect.bottom);
            if (dy !== 0) {
              column.scrollTop += dy;
            }
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, boardRef]);
}
