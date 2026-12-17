import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import {
  otherDevices,
  remoteCursors,
  type AwarenessChanges,
} from "../presence/awareness";
import { FRIEND_MOVE_MS, FRIEND_REST_MS, startDemoFriend } from "./demoFriend";

// y-protocols는 불러올 때 Date.now를 잡아 둔다. 가짜 타이머로는 그 시계가 움직이지 않아서 먼저 바꿔 둔다.
const clock = vi.hoisted(() => {
  const state = { now: 1_800_000_000_000 };
  Date.now = () => state.now;
  return state;
});
/** 시계와 타이머를 같이 민다 */
const pass = (ms: number) => {
  for (let left = ms; left > 0; left -= 250) {
    const step = Math.min(left, 250);
    clock.now += step;
    vi.advanceTimersByTime(step);
  }
};

const person = { id: "f", nickname: "민지(견본)", color: "#DB2777" };
const stops = [
  { pinId: "a", position: { lat: 35.1, lng: 129.1 } },
  { pinId: "b", position: { lat: 35.2, lng: 129.2 } },
  { pinId: "c", position: { lat: 35.3, lng: 129.3 } },
];

let friend: Awareness;
let mine: Awareness;
/** 내 쪽에서 사라진 기기 */
let gone: number[];
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  friend = new Awareness(new Y.Doc());
  mine = new Awareness(new Y.Doc());
  gone = [];
  mine.on("change", ({ removed }: AwarenessChanges) => gone.push(...removed));
});
afterEach(() => {
  mine.destroy();
  vi.useRealTimers();
});

const others = () => otherDevices(mine.getStates(), mine.clientID);
const cursor = () => remoteCursors(others())[0];
const selection = () => others()[0]?.presence.selection;
const enter = (still: boolean) =>
  startDemoFriend(friend, mine, person, stops, { still });

describe("견본의 가짜 친구", () => {
  it("다른 기기로 보이고 커서에 이름이 붙는다", () => {
    const leave = enter(false);
    expect(others()).toHaveLength(1);
    expect(cursor()?.nickname).toBe("민지(견본)");
    expect(selection()).toBe("a");
    leave();
  });

  it("차례로 한 번 둘러보고 커서를 거둔다. 접속은 남는다", () => {
    const leave = enter(false);
    const start = cursor()?.position.lat ?? 0;
    pass(FRIEND_REST_MS + FRIEND_MOVE_MS / 2);
    expect(cursor()?.position.lat).toBeGreaterThan(start);
    expect(cursor()?.position.lat).toBeLessThan(start + 0.1);
    expect(selection()).toBeNull();

    const seen: unknown[] = [];
    for (let i = 0; i < 40; i++) {
      pass(500);
      if (selection() && seen.at(-1) !== selection()) {
        seen.push(selection());
      }
    }
    expect(seen).toEqual(["b", "c"]);
    expect(cursor()).toBeUndefined();
    expect(selection()).toBeNull();
    expect(others()).toHaveLength(1);
    leave();
  });

  it("움직임 줄이기면 마지막 곳에 가만히 있다가 커서를 거둔다", () => {
    const leave = enter(true);
    expect(selection()).toBe("c");
    const start = cursor()?.position;
    pass(FRIEND_REST_MS - 500);
    expect(cursor()?.position).toEqual(start);
    pass(1000);
    expect(cursor()).toBeUndefined();
    leave();
  });

  it("오래 열어 두어도 사라지지 않고, 나가면 사라진다", () => {
    const leave = enter(false);
    pass(5 * 60_000);
    expect(gone).toEqual([]);
    expect(others()).toHaveLength(1);
    leave();
    expect(gone).toEqual([friend.clientID]);
    pass(60_000);
    expect(others()).toHaveLength(0);
  });

  it("타이머가 멈춘 탭을 다시 열어도 사라지지 않는다", () => {
    const leave = enter(true);
    clock.now += 60_000;
    pass(5000);
    expect(gone).toEqual([]);
    expect(others()).toHaveLength(1);
    leave();
  });
});
