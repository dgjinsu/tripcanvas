// 길게 누르기 판정. 시간은 바깥에서 잰다: 'pressing'에 들어가면 타이머를 켜고, 나오면 끈다.
// 타이머가 끝나면 { type: "timeout" }을 넣는다.
import type { Point } from "./mapView";

export const LONG_PRESS_MS = 500;
/** 이만큼 넘게 움직이면 지도를 끄는 것으로 보고 취소한다 */
export const LONG_PRESS_SLOP_PX = 10;

export type LongPressState =
  | { phase: "idle" }
  /** 손가락 하나가 눌려 있고 아직 많이 움직이지 않았다 */
  | { phase: "pressing"; pointerId: number; start: Point }
  /** 이미 판정했거나(울림, 취소) 두 손가락이다. 모든 손가락이 떨어질 때까지 기다린다 */
  | { phase: "waiting"; pointers: readonly number[] };

export type LongPressEvent =
  | { type: "down"; pointerId: number; point: Point }
  | { type: "move"; pointerId: number; point: Point }
  /** 손을 떼거나 브라우저가 취소했다 */
  | { type: "up"; pointerId: number }
  | { type: "timeout" };

export interface LongPressStep {
  state: LongPressState;
  /** 길게 누르기로 판정했으면 누른 자리 */
  fire: Point | null;
}

export const LONG_PRESS_IDLE: LongPressState = { phase: "idle" };

function moved(from: Point, to: Point, slop: number): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > slop;
}

export function stepLongPress(
  state: LongPressState,
  event: LongPressEvent,
  slop: number = LONG_PRESS_SLOP_PX,
): LongPressStep {
  const next = (s: LongPressState, fire: Point | null = null) => ({
    state: s,
    fire,
  });

  switch (event.type) {
    case "down":
      if (state.phase === "idle") {
        return next({
          phase: "pressing",
          pointerId: event.pointerId,
          start: event.point,
        });
      }
      if (state.phase === "pressing") {
        // 두 번째 손가락: 확대하려는 것이다.
        if (state.pointerId === event.pointerId) {
          return next(state);
        }
        return next({
          phase: "waiting",
          pointers: [state.pointerId, event.pointerId],
        });
      }
      return next(
        state.pointers.includes(event.pointerId)
          ? state
          : {
              phase: "waiting",
              pointers: [...state.pointers, event.pointerId],
            },
      );

    case "move":
      if (
        state.phase === "pressing" &&
        state.pointerId === event.pointerId &&
        moved(state.start, event.point, slop)
      ) {
        return next({ phase: "waiting", pointers: [state.pointerId] });
      }
      return next(state);

    case "up":
      if (state.phase === "pressing") {
        return next(
          state.pointerId === event.pointerId ? LONG_PRESS_IDLE : state,
        );
      }
      if (state.phase === "waiting") {
        const pointers = state.pointers.filter((id) => id !== event.pointerId);
        return next(
          pointers.length === 0
            ? LONG_PRESS_IDLE
            : { phase: "waiting", pointers },
        );
      }
      return next(state);

    case "timeout":
      if (state.phase === "pressing") {
        return next(
          { phase: "waiting", pointers: [state.pointerId] },
          state.start,
        );
      }
      return next(state);
  }
}
