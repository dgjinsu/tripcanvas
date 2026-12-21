import { describe, expect, it } from "vitest";
import {
  followersOf,
  followsBackTo,
  hasFollower,
  originAfterRelay,
  pickDevice,
  shouldYield,
  viewToSend,
} from "./followView";

const minji = { id: "p-minji", nickname: "민지", color: "#DB2777" };
const junho = { id: "p-junho", nickname: "준호", color: "#047857" };
const ME = 1;

/** clientId → following */
const following = (links: Record<number, number | null>) =>
  new Map<number, unknown>(
    Object.entries(links).map(([id, to]) => [Number(id), { following: to }]),
  );

describe("따라갈 기기 고르기", () => {
  const states = new Map<number, unknown>([
    [ME, { participant: minji }],
    [30, { participant: minji }],
    [20, { participant: minji }],
    [10, { participant: junho }],
    [40, {}],
  ]);

  it("커서가 가장 나중에 움직인 기기를 고른다. 내 기기는 뺀다", () => {
    const order = new Map([
      [ME, 9],
      [20, 1],
      [30, 5],
      [10, 7],
    ]);
    expect(pickDevice(states, "p-minji", ME, order)).toBe(30);
  });

  it("커서를 움직인 기기가 없으면 clientId가 작은 기기다. 없는 사람이면 null이다", () => {
    expect(pickDevice(states, "p-minji", ME, new Map())).toBe(20);
    expect(pickDevice(states, "p-none", ME, new Map())).toBeNull();
  });
});

describe("서로 따라가기", () => {
  it("사슬을 따라가 내가 나오는지 본다. 나를 뺀 고리가 있어도 끝난다", () => {
    expect(followsBackTo(following({ 2: 3, 3: ME }), 2, ME)).toBe(true);
    expect(followsBackTo(following({ 2: 3, 3: null }), 2, ME)).toBe(false);
    expect(followsBackTo(following({ 2: 3, 3: 2 }), 2, ME)).toBe(false);
  });

  it("상대가 새로 나를 따라오면 내가 멈춘다. 전부터 따라오고 있었으면 멈추지 않는다", () => {
    const states = following({ [ME]: 2, 2: ME });
    const base = { states, myClientId: ME, leaderId: 2 };
    expect(shouldYield({ ...base, before: null })).toBe(true);
    expect(shouldYield({ ...base, before: ME })).toBe(false);
  });

  it("상대가 다른 사람을 따라가는 것은 괜찮다", () => {
    const states = following({ [ME]: 2, 2: 3, 3: null });
    expect(
      shouldYield({ states, myClientId: ME, leaderId: 2, before: null }),
    ).toBe(false);
  });
});

describe("나를 따라오는 사람", () => {
  it("참여자 id로 묶는다. 이름을 모르는 기기도 따라오는 것으로 친다", () => {
    const states = new Map<number, unknown>([
      [ME, { following: ME }],
      [2, { participant: junho, following: ME }],
      [3, { participant: junho, following: ME }],
      [4, { participant: minji, following: 2 }],
    ]);
    expect(followersOf(states, ME)).toEqual([junho]);
    expect(hasFollower(states, ME)).toBe(true);
    expect(hasFollower(new Map([[5, { following: ME }]]), ME)).toBe(true);
    expect(hasFollower(new Map([[ME, { following: ME }]]), ME)).toBe(false);
  });
});

describe("보낼 값", () => {
  const map = { center: { lat: 35.1, lng: 129.03 }, level: 4 };

  it("지도 가운데는 사람이 끌어서 정한 때만 나간다", () => {
    expect(viewToSend({ kind: "dragged" }, map)).toEqual({
      kind: "free",
      lat: 35.1,
      lng: 129.03,
      level: 4,
    });
    const others = [
      viewToSend({ kind: "pin", pinId: "pin-1" }, map),
      viewToSend({ kind: "fit" }, map),
      viewToSend({ kind: "held", last: null }, map),
      viewToSend({ kind: "point", position: { lat: 1, lng: 2 } }, map),
      viewToSend({ kind: "relay", view: { kind: "fit" } }, map),
    ];
    expect(others).toEqual([
      { kind: "pin", pinId: "pin-1", level: 4 },
      { kind: "fit" },
      null,
      { kind: "free", lat: 1, lng: 2, level: 4 },
      { kind: "fit" },
    ]);
  });

  it("따라가기를 멈춘 뒤에도 지도 가운데가 아니라 받은 값에서 정한다", () => {
    const after = (view: Parameters<typeof originAfterRelay>[0]) =>
      viewToSend(originAfterRelay(view), map);
    expect(after({ kind: "free", lat: 1, lng: 2, level: 9 })).toEqual({
      kind: "free",
      lat: 1,
      lng: 2,
      level: 4,
    });
    expect(after({ kind: "pin", pinId: "pin-1", level: 9 })).toEqual({
      kind: "pin",
      pinId: "pin-1",
      level: 4,
    });
    expect(after({ kind: "fit" })).toEqual({ kind: "fit" });
  });
});
