import { describe, expect, it } from "vitest";
import {
  LONG_PRESS_IDLE,
  stepLongPress,
  type LongPressEvent,
  type LongPressState,
} from "./longPress";
import type { Point } from "./mapView";

/** 이벤트를 차례로 넣고 마지막 상태와 울린 자리들을 돌려준다 */
function run(
  events: LongPressEvent[],
  start: LongPressState = LONG_PRESS_IDLE,
) {
  let state = start;
  const fired: Point[] = [];
  for (const event of events) {
    const step = stepLongPress(state, event);
    state = step.state;
    if (step.fire) {
      fired.push(step.fire);
    }
  }
  return { state, fired };
}

const down = (pointerId: number, x = 100, y = 100): LongPressEvent => ({
  type: "down",
  pointerId,
  point: { x, y },
});
const move = (pointerId: number, x: number, y: number): LongPressEvent => ({
  type: "move",
  pointerId,
  point: { x, y },
});
const up = (pointerId: number): LongPressEvent => ({ type: "up", pointerId });
const timeout: LongPressEvent = { type: "timeout" };

describe("길게 누르기 판정", () => {
  it("누른 채 시간이 다 되면 누른 자리에서 한 번 울린다", () => {
    const { state, fired } = run([down(1, 30, 40), timeout, timeout]);
    expect(fired).toEqual([{ x: 30, y: 40 }]);
    expect(state).toEqual({ phase: "waiting", pointers: [1] });
  });

  it("손을 떼면 처음으로 돌아가고 다시 누를 수 있다", () => {
    const { state, fired } = run([down(1), timeout, up(1), down(2, 5, 6)]);
    expect(fired).toEqual([{ x: 100, y: 100 }]);
    expect(state).toEqual({
      phase: "pressing",
      pointerId: 2,
      start: { x: 5, y: 6 },
    });
  });

  it("시간이 되기 전에 떼면 울리지 않는다", () => {
    const { state, fired } = run([down(1), up(1), timeout]);
    expect(fired).toEqual([]);
    expect(state).toEqual(LONG_PRESS_IDLE);
  });

  it("10px까지 흔들리는 것은 봐준다", () => {
    const { fired } = run([down(1), move(1, 106, 108), timeout]);
    expect(fired).toEqual([{ x: 100, y: 100 }]);
  });

  it("10px 넘게 움직이면 지도를 끄는 것으로 보고 취소한다", () => {
    const { state, fired } = run([down(1), move(1, 108, 107), timeout]);
    expect(fired).toEqual([]);
    expect(state).toEqual({ phase: "waiting", pointers: [1] });
  });

  it("다시 제자리로 돌아와도 한 번 취소한 누르기는 울리지 않는다", () => {
    const { fired } = run([
      down(1),
      move(1, 130, 100),
      move(1, 100, 100),
      timeout,
    ]);
    expect(fired).toEqual([]);
  });

  it("두 손가락이면 취소하고 둘 다 뗄 때까지 기다린다", () => {
    const pinch = run([down(1), down(2, 200, 200), timeout]);
    expect(pinch.fired).toEqual([]);
    expect(pinch.state).toEqual({ phase: "waiting", pointers: [1, 2] });

    const oneLifted = run([up(1), timeout], pinch.state);
    expect(oneLifted.fired).toEqual([]);
    expect(oneLifted.state).toEqual({ phase: "waiting", pointers: [2] });

    expect(run([up(2)], oneLifted.state).state).toEqual(LONG_PRESS_IDLE);
  });

  it("남은 손가락 하나로는 다시 길게 누르기가 되지 않는다", () => {
    const { fired } = run([down(1), down(2), up(2), timeout]);
    expect(fired).toEqual([]);
  });

  it("다른 손가락의 움직임과 떼기는 지금 누르기에 영향이 없다", () => {
    const { fired } = run([down(1), move(9, 500, 500), up(9), timeout]);
    expect(fired).toEqual([{ x: 100, y: 100 }]);
  });

  it("같은 손가락의 누르기가 두 번 와도 두 손가락으로 보지 않는다", () => {
    const { fired } = run([down(1), down(1), timeout]);
    expect(fired).toEqual([{ x: 100, y: 100 }]);
  });

  it("누르지 않은 손가락을 떼도 아무 일이 없다", () => {
    expect(run([up(3)]).state).toEqual(LONG_PRESS_IDLE);
  });
});
