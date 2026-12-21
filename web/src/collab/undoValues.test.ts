import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { confirmLodging } from "./lodging";
import {
  createDroppedPin,
  deletePin,
  movePin,
  readPin,
  renamePin,
  setPinCategory,
  setPinMemo,
  setPinPrice,
} from "./pins";
import { confirmPin, moveStop, readRoute, setPinDay } from "./route";
import { setDayStart, setPinArriveAt } from "./schedule";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import { unvote, vote } from "./votes";

const SETUP = Symbol("setup");
const PINS = ["p1", "p2", "p3", "p4"];

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

/** Day 1에 장소 네 곳이 있는 문서 둘. 동시에 쓴 값은 b가 남는다 */
function twoDevices() {
  const devices = [1, 2].map((clientID) => {
    const doc = new Y.Doc();
    doc.clientID = clientID;
    return doc;
  }) as [Y.Doc, Y.Doc];
  const [a, b] = devices;
  for (const id of PINS) {
    const ctx = { participantId: "u1", origin: SETUP, newId: () => id };
    createDroppedPin(a, { position: { lat: 35, lng: 129 } }, ctx);
    confirmPin(a, id, 1, ctx);
  }
  sync(a, b);
  return { a, b, undoA: createTripUndo(a), undoB: createTripUndo(b) };
}

const list = (doc: Y.Doc, day = 1) => readRoute(doc, 3).days.get(day) ?? [];

describe("동시에 옮긴 동선 항목의 되돌리기", () => {
  it("남은 값을 쓴 사람이 되돌리면 옮기기 전 자리로 간다. 항목이 사라지지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(a, "p2", 1, "p4", null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    expect(list(a, 2)).toEqual(["p2"]);

    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(list(a)).toEqual(PINS);
    expect(list(b)).toEqual(PINS);

    expect(undoB.redo()).toBe(true);
    sync(a, b);
    expect(list(a, 2)).toEqual(["p2"]);
    expect(list(b, 2)).toEqual(["p2"]);
  });

  it("앞서 같은 곳을 여러 번 옮긴 기기에서 되돌려도 사라지지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(b, "p2", 1, null, "p1", undoB.origin);
    moveStop(b, "p2", 1, "p4", null, undoB.origin);
    sync(a, b);
    moveStop(a, "p2", 3, null, null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(list(a)).toEqual(["p1", "p3", "p4", "p2"]);
    expect(list(b)).toEqual(["p1", "p3", "p4", "p2"]);
  });

  it("남이 나중에 옮긴 자리는 덮지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(a, "p2", 1, "p4", null, undoA.origin);
    moveStop(b, "p2", 2, null, null, undoB.origin);
    sync(a, b);
    moveStop(a, "p2", 3, null, null, undoA.origin);
    sync(a, b);
    expect(undoB.undo()).toBe(false);
    sync(a, b);
    expect(list(a, 3)).toEqual(["p2"]);
    expect(list(b, 3)).toEqual(["p2"]);
  });

  it("둘이 마구 옮기고 되돌리고 다시 해도 항목이 사라지지 않고 두 문서가 같다", () => {
    let state = 7;
    const pick = (count: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * count);
    };
    for (let round = 0; round < 300; round++) {
      const { a, b, undoA, undoB } = twoDevices();
      for (let step = 0; step < 25; step++) {
        const [doc, undo] = pick(2) ? [a, undoA] : [b, undoB];
        const what = pick(6);
        if (what < 3) {
          // 한 곳만 여러 번 옮기는 판도 섞는다.
          const pin = PINS[pick(1 + (round % 4))]!;
          const before = PINS[pick(4)]!;
          const day = 1 + pick(2);
          moveStop(doc, pin, day, before, null, undo.origin);
        } else if (what === 3) {
          undo.undo();
        } else if (what === 4) {
          undo.redo();
        } else {
          sync(a, b);
        }
        expect(tripMaps(doc).stops.size).toBe(4);
      }
      sync(a, b);
      expect(tripMaps(a).stops.size).toBe(4);
      expect(tripMaps(a).stops.toJSON()).toEqual(tripMaps(b).stops.toJSON());
    }
  });
});

/** 두 문서의 모든 맵 */
const dump = (doc: Y.Doc) =>
  Object.values({ ...tripMaps(doc) }).map((map) => map.toJSON());

describe("동시에 고친 값의 되돌리기", () => {
  const spot = (n: number) => ({ lat: 35 + n, lng: 129 });
  const fields: Record<
    string,
    (doc: Y.Doc, n: number, origin: symbol) => void
  > = {
    위치: (doc, n, origin) => movePin(doc, "p1", spot(n), origin),
    이름: (doc, n, origin) => renamePin(doc, "p1", `이름 ${n}`, origin),
    메모: (doc, n, origin) => setPinMemo(doc, "p1", `메모 ${n}`, origin),
    가격: (doc, n, origin) => setPinPrice(doc, "p1", n * 1000, origin),
    카테고리: (doc, n, origin) =>
      setPinCategory(
        doc,
        "p1",
        (["food", "cafe", "sight"] as const)[n - 1]!,
        origin,
      ),
    "방문 시각": (doc, n, origin) => setPinArriveAt(doc, "p1", n * 60, origin),
    "시작 시각": (doc, n, origin) => setDayStart(doc, 1, n * 60, origin),
    "묵는 숙소": (doc, n, origin) =>
      confirmLodging(doc, `p${n + 1}`, [1], {
        participantId: "u1",
        origin,
        now: () => n,
      }),
  };

  for (const [name, write] of Object.entries(fields)) {
    it(`${name}: 남은 값을 되돌리면 고치기 전 값이 나온다. 다시 하면 내 값이다`, () => {
      const { a, b, undoA, undoB } = twoDevices();
      for (const id of PINS) {
        setPinCategory(a, id, "lodging", SETUP);
      }
      write(a, 3, SETUP);
      sync(a, b);
      const before = dump(b);
      write(a, 1, undoA.origin);
      write(b, 2, undoB.origin);
      const mine = dump(b);
      sync(a, b);
      expect(dump(a)).toEqual(mine);

      expect(undoB.undo()).toBe(true);
      sync(a, b);
      expect(dump(a)).toEqual(before);
      expect(dump(b)).toEqual(before);

      expect(undoB.redo()).toBe(true);
      sync(a, b);
      expect(dump(a)).toEqual(mine);
    });

    it(`${name}: 남의 값이 남았으면 되돌려도 그대로다`, () => {
      const { a, b, undoA, undoB } = twoDevices();
      for (const id of PINS) {
        setPinCategory(a, id, "lodging", SETUP);
      }
      write(a, 3, SETUP);
      sync(a, b);
      write(a, 1, undoA.origin);
      write(b, 2, undoB.origin);
      sync(a, b);
      const shown = dump(a);
      expect(undoA.undo()).toBe(false);
      sync(a, b);
      expect(dump(a)).toEqual(shown);
      expect(dump(b)).toEqual(shown);
    });
  }

  it("동시에 옮긴 핀을 지웠다 되돌린 뒤 옮기기까지 되돌려도 위치가 있다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    movePin(a, "p1", spot(1), undoA.origin);
    movePin(b, "p1", spot(2), undoB.origin);
    sync(a, b);
    deletePin(b, "p1", { participantId: "u1", origin: undoB.origin });
    expect(undoB.undo()).toBe(true);
    expect(readPin(b, "p1")).toMatchObject({ position: spot(2) });
    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(readPin(a, "p1")).toMatchObject({ position: spot(0) });
    expect(readPin(b, "p1")).toMatchObject({ position: spot(0) });
  });

  it("지웠다 되돌린 핀에서도 남이 나중에 쓴 값을 덮지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    renamePin(a, "p1", "처음", SETUP);
    renamePin(a, "p1", "A값", undoA.origin);
    sync(a, b);
    renamePin(b, "p1", "B값", undoB.origin);
    sync(a, b);
    deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
    expect(undoA.undo()).toBe(true);
    expect(readPin(a, "p1")?.name).toBe("B값");
    expect(undoA.undo()).toBe(false);
    sync(a, b);
    expect(readPin(a, "p1")?.name).toBe("B값");
    expect(readPin(b, "p1")?.name).toBe("B값");
  });

  it("한 번 더 고쳤다 되돌린 칸에서도 남이 나중에 쓴 값을 덮지 않는다", () => {
    const { a, b, undoA, undoB } = twoDevices();
    moveStop(a, "p2", 2, null, null, undoA.origin);
    sync(a, b);
    moveStop(b, "p2", 3, null, null, undoB.origin);
    sync(a, b);
    moveStop(a, "p2", 1, null, "p1", undoA.origin);
    expect(undoA.undo()).toBe(true);
    expect(list(a, 3)).toEqual(["p2"]);
    expect(undoA.undo()).toBe(false);
    sync(a, b);
    expect(list(b, 3)).toEqual(["p2"]);
  });

  it("뺐다가 다시 넣은 사이에 남이 옮겼어도 두 번 되돌리면 처음 자리다", () => {
    const { a, b, undoB } = twoDevices();
    setPinDay(b, "p2", null, undoB.origin);
    setPinDay(b, "p2", 2, undoB.origin);
    moveStop(a, "p2", 3, null, null, SETUP);
    sync(a, b);
    expect(list(b, 2)).toEqual(["p2"]);
    expect(undoB.undo()).toBe(true);
    expect(undoB.undo()).toBe(true);
    sync(a, b);
    expect(list(a)).toEqual(PINS);
    expect(list(b)).toEqual(PINS);
  });

  it("한 기기가 이어서 쓴 값이 한 항목으로 합쳐져도 차례대로 되돌린다", () => {
    const { b, undoB } = twoDevices();
    let at = 0;
    const now = () => (at += 1);
    vote(b, "p1", "u1", SETUP, now);
    unvote(b, "p1", "u1", undoB.origin);
    vote(b, "p1", "u1", undoB.origin, now);
    undoB.undo();
    vote(b, "p1", "u1", undoB.origin, now);
    undoB.undo();
    expect(undoB.undo()).toBe(true);
    expect(tripMaps(b).votes.toJSON()).toEqual({ "p1:u1": 1 });
  });

  for (const times of [1, 2]) {
    it(`핀을 ${times}번 지웠다 되살린 뒤에도 남이 비운 칸은 앞의 값으로 돌아간다`, () => {
      const { a, b, undoA, undoB } = twoDevices();
      setPinMemo(a, "p1", "처음", SETUP);
      setPinMemo(a, "p1", "A 메모", undoA.origin);
      deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
      undoA.undo();
      sync(a, b);
      setPinMemo(b, "p1", "B 메모", undoB.origin);
      setPinMemo(b, "p1", "", undoB.origin);
      sync(a, b);
      if (times === 2) {
        deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
        undoA.undo();
      }
      expect(readPin(a, "p1")?.memo).toBeUndefined();
      expect(undoA.undo()).toBe(true);
      sync(a, b);
      expect(readPin(b, "p1")?.memo).toBe("처음");
    });
  }

  it("되살린 핀을 남이 다시 지워 내용이 치워졌어도 그 앞 단계까지 되돌린다", () => {
    const { a, b, undoA } = twoDevices();
    renamePin(a, "p2", "둘째", SETUP);
    renamePin(a, "p2", "고친 둘째", undoA.origin);
    renamePin(a, "p1", "A1", undoA.origin);
    deletePin(a, "p1", { participantId: "u1", origin: undoA.origin });
    undoA.undo();
    renamePin(a, "p1", "A2", undoA.origin);
    undoA.undo();
    setPinMemo(a, "p2", "메모", undoA.origin);
    sync(a, b);
    deletePin(b, "p1", { participantId: "u1", origin: SETUP });
    sync(a, b);
    expect(undoA.undo()).toBe(true);
    expect(undoA.undo()).toBe(false);
    expect(undoA.undo()).toBe(true);
    expect(readPin(a, "p2")?.name).toBe("둘째");
    expect(undoA.canUndo()).toBe(false);
  });

  // 저마다 다른 글만 써서 지금 보이는 값이 누구의 어느 동작인지 안다. 되돌린 뒤의 값을 하나하나 견준다.
  it("둘이 마구 고치고 비우고 지우고 되돌려도 내 값이면 앞의 값으로, 남의 값이면 그대로다", () => {
    let state = 11;
    const pick = (count: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((state / 2_147_483_648) * count);
    };
    type Fields = { name?: string; memo?: string } | null;
    interface Step {
      pin: string;
      before: Fields;
      after: Fields;
    }
    const fields = (doc: Y.Doc, pin: string): Fields => {
      const found = readPin(doc, pin);
      return found && { name: found.name, memo: found.memo };
    };
    let checked = 0;
    for (let round = 0; round < 400; round++) {
      const { a, b, undoA, undoB } = twoDevices();
      for (const id of PINS) {
        renamePin(a, id, id, SETUP);
        setPinMemo(a, id, `${id} 메모`, SETUP);
      }
      sync(a, b);
      const devices = [
        { doc: a, undo: undoA, done: [] as Step[], undone: [] as Step[] },
        { doc: b, undo: undoB, done: [] as Step[], undone: [] as Step[] },
      ];
      /** 되돌리거나 다시 한 기기. 되살린 값은 글이 같아도 그 기기가 쓴 값이라, 다른 기기의 되돌리기가 듣지 않을 수 있다 */
      const revived = new Map<string, Set<Y.Doc>>();
      for (let turn = 0; turn < 30; turn++) {
        const { doc, undo, done, undone } = devices[pick(2)]!;
        const what = pick(10);
        if (what < 5) {
          const pin = PINS[pick(2)]!;
          const before = fields(doc, pin);
          const text = `${round}-${turn}`;
          const wrote =
            what < 2
              ? renamePin(doc, pin, text, undo.origin)
              : what === 2
                ? setPinMemo(doc, pin, text, undo.origin)
                : what === 3
                  ? setPinMemo(doc, pin, "", undo.origin)
                  : deletePin(doc, pin, {
                      participantId: "u1",
                      origin: undo.origin,
                    });
          const after = fields(doc, pin);
          if (wrote && JSON.stringify(before) !== JSON.stringify(after)) {
            done.push({ pin, before, after });
            undone.length = 0;
          }
        } else if (what === 9) {
          sync(a, b);
        } else {
          const back = what < 8;
          const step = (back ? done : undone).pop();
          if (!step) {
            continue;
          }
          const [from, to] = back
            ? [step.after, step.before]
            : [step.before, step.after];
          const was = fields(doc, step.pin);
          const changed = back ? undo.undo() : undo.redo();
          const now = fields(doc, step.pin);
          const others = [...(revived.get(step.pin) ?? [])].some(
            (other) => other !== doc,
          );
          revived.set(step.pin, (revived.get(step.pin) ?? new Set()).add(doc));
          if (changed) {
            // 그다음 반대로 누르면 방금 전 상태로 간다. 그사이 남이 고쳤으면 처음 적은 값과 다르다.
            (back ? undone : done).push({
              pin: step.pin,
              before: back ? now : was,
              after: back ? was : now,
            });
          }
          if (was === null && now !== null) {
            // 핀을 되살렸다. 지우기 전 그대로다.
            expect(now).toEqual(to);
          } else if (was !== null && now !== null && from && to) {
            for (const key of ["name", "memo"] as const) {
              if (from[key] === to[key]) {
                // 이 단계가 고친 칸이 아니다.
                expect(now[key]).toBe(was[key]);
              } else if (was[key] === undefined && from[key] !== undefined) {
                // 남이 비운 칸은 앞의 값으로 돌아갈 수 있다.
                expect([undefined, to[key]]).toContain(now[key]);
              } else if (was[key] !== from[key]) {
                // 남의 값이 보인다.
                expect(now[key]).toBe(was[key]);
              } else if (others) {
                expect([was[key], to[key]]).toContain(now[key]);
              } else {
                expect(now[key]).toBe(to[key]);
                checked += 1;
              }
            }
          }
        }
        for (const id of PINS) {
          const left = readPin(doc, id);
          if (left) {
            expect(left.name).toBeTruthy();
            expect(left).toMatchObject({ position: spot(0) });
          }
        }
      }
      sync(a, b);
      expect(dump(a)).toEqual(dump(b));
    }
    expect(checked).toBeGreaterThan(500);
    // 400판을 모두 돌려 견주는 계산이라 정말 느리다. CI에서 1.3초, 바쁜 컴퓨터에서 9초까지 걸려 기본 5초를 넘는다.
  }, 30_000);
});
