import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  confirmLodging,
  dayLodging,
  lodgingStates,
  nightCountOf,
  observeLodging,
  readLodging,
  unconfirmLodging,
  type LodgingContext,
} from "./lodging";
import {
  createDroppedPin,
  deletePin,
  readPins,
  setPinCategory,
  type Category,
} from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const BUSAN = { lat: 35.1587, lng: 129.1604 };
const ORIGIN = Symbol("test");
/** 2박 3일 */
const DAYS = 3;

function ctx(participantId = "u1", at = 100): LodgingContext {
  return { participantId, origin: ORIGIN, now: () => at };
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

function addPin(doc: Y.Doc, id: string, category: Category = "lodging") {
  createDroppedPin(
    doc,
    { position: BUSAN, category },
    { participantId: "u1", origin: ORIGIN, newId: () => id, now: () => 1 },
  );
}

function twoDocs(...ids: string[]): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  ids.forEach((id) => addPin(a, id));
  sync(a, b);
  return [a, b];
}

const lodgingOf = (doc: Y.Doc) => tripMaps(doc).lodging.toJSON();
const nightsOf = (doc: Y.Doc) =>
  Object.fromEntries(
    [...readLodging(doc, DAYS).nights].map(([n, s]) => [n, s.pinId]),
  );

describe("숙소 확정", () => {
  it("고른 밤들을 밤 번호 키에 한 트랜잭션으로 쓴다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));

    expect(confirmLodging(doc, "h1", [2, 1, 2], ctx("u2", 50))).toBe(true);

    expect(origins).toEqual([ORIGIN]);
    expect(lodgingOf(doc)).toEqual({
      "1": { pinId: "h1", by: "u2", at: 50 },
      "2": { pinId: "h1", by: "u2", at: 50 },
    });
    // 핀에는 상태를 적지 않는다(결정 0005).
    expect(tripMaps(doc).pins.get("h1")).toBeInstanceOf(Y.Map);
    expect(readPins(doc)[0]).not.toHaveProperty("confirmed");
  });

  it("다른 숙소가 있던 밤은 바뀌고, 이미 이 숙소인 밤도 고른 밤이면 새로 쓴다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "h2");
    confirmLodging(doc, "h1", [1, 2], ctx("u1", 10));
    confirmLodging(doc, "h2", [2], ctx("u2", 20));
    const writes = vi.fn();
    doc.on("afterTransaction", writes);

    expect(confirmLodging(doc, "h2", [2], ctx("u3", 30))).toBe(true);

    expect(writes).toHaveBeenCalledTimes(1);
    expect(lodgingOf(doc)).toEqual({
      "1": { pinId: "h1", by: "u1", at: 10 },
      "2": { pinId: "h2", by: "u3", at: 30 },
    });
  });

  it("숙소가 아닌 핀이나 없는 핀은 false고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    addPin(doc, "p1", "food");
    expect(confirmLodging(doc, "p1", [1], ctx())).toBe(false);
    expect(confirmLodging(doc, "nope", [1], ctx())).toBe(false);
    expect(lodgingOf(doc)).toEqual({});
  });

  it("밤이 비었거나 정수가 아니면 던진다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    expect(() => confirmLodging(doc, "h1", [], ctx())).toThrow(RangeError);
    expect(() => confirmLodging(doc, "h1", [0], ctx())).toThrow(RangeError);
    expect(() => confirmLodging(doc, "h1", [1.5], ctx())).toThrow(RangeError);
    expect(() => confirmLodging(doc, "h1", [1], ctx(""))).toThrow(RangeError);
    expect(lodgingOf(doc)).toEqual({});
  });

  it("되돌리면 고른 밤 중 이 숙소인 밤만 지운다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "h2");
    confirmLodging(doc, "h1", [1], ctx());
    confirmLodging(doc, "h2", [2], ctx());

    expect(unconfirmLodging(doc, "h1", [1, 2], ORIGIN)).toBe(true);

    expect(nightsOf(doc)).toEqual({ 2: "h2" });
    expect(unconfirmLodging(doc, "nope", [1], ORIGIN)).toBe(false);
  });
});

describe("숙소 확정 읽기", () => {
  it("기간 밖 밤, 틀린 키와 값, 지워진 핀, 숙소가 아닌 핀은 없는 것으로 본다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "p1", "food");
    const { lodging } = tripMaps(doc);
    doc.transact(() => {
      lodging.set("1", { pinId: "h1", by: "u1", at: 5 });
      lodging.set("2", { pinId: "p1", by: "u1", at: 5 });
      lodging.set("3", { pinId: "h1", by: "u1", at: 5 });
      lodging.set("01", { pinId: "h1" });
      lodging.set("0", { pinId: "h1" });
      lodging.set("x", { pinId: "h1" });
    });

    const read = readLodging(doc, DAYS);
    expect(read.nightCount).toBe(2);
    expect([...read.nights]).toEqual([[1, { pinId: "h1", by: "u1", at: 5 }]]);

    // 기간을 늘리면 돌아온다. 값을 지우지 않았기 때문이다.
    expect([...readLodging(doc, 4).nights.keys()]).toEqual([1, 3]);

    doc.transact(() => lodging.set("1", "h1"));
    expect(readLodging(doc, DAYS).nights.size).toBe(0);
  });

  it("확정한 사람과 시각의 모양이 틀리면 null로 읽는다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    tripMaps(doc).lodging.set("1", { pinId: "h1", by: 3, at: "x" });
    expect(readLodging(doc, DAYS).nights.get(1)).toEqual({
      pinId: "h1",
      by: null,
      at: null,
    });
  });

  it("숙소 카테고리를 다른 것으로 바꾸면 없는 것으로 보고, 되돌리면 돌아온다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    confirmLodging(doc, "h1", [1], ctx());
    setPinCategory(doc, "h1", "sight", ORIGIN);
    expect(readLodging(doc, DAYS).nights.size).toBe(0);
    setPinCategory(doc, "h1", "lodging", ORIGIN);
    expect(nightsOf(doc)).toEqual({ 1: "h1" });
  });

  it("밤 수는 Day 수보다 하나 적고 당일치기는 0이다", () => {
    expect(nightCountOf(3)).toBe(2);
    expect(nightCountOf(1)).toBe(0);
    expect(nightCountOf(0)).toBe(0);
  });
});

describe("탈락과 동선 속 숙소", () => {
  it("모든 밤이 정해져야 뽑히지 않은 숙소가 탈락이다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "h2");
    addPin(doc, "p1", "food");

    confirmLodging(doc, "h1", [1], ctx());
    let states = lodgingStates(readPins(doc), readLodging(doc, DAYS));
    expect(Object.fromEntries(states)).toEqual({
      h1: { status: "confirmed", nights: [1] },
      h2: { status: "candidate" },
    });

    confirmLodging(doc, "h1", [2], ctx());
    states = lodgingStates(readPins(doc), readLodging(doc, DAYS));
    expect(Object.fromEntries(states)).toEqual({
      h1: { status: "confirmed", nights: [1, 2] },
      h2: { status: "rejected" },
    });

    // 확정을 되돌리면 저절로 다시 후보가 된다.
    unconfirmLodging(doc, "h1", [2], ORIGIN);
    states = lodgingStates(readPins(doc), readLodging(doc, DAYS));
    expect(states.get("h2")).toEqual({ status: "candidate" });
  });

  it("당일치기 여행에서는 아무 숙소도 탈락이 아니다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    const states = lodgingStates(readPins(doc), readLodging(doc, 1));
    expect(states.get("h1")).toEqual({ status: "candidate" });
  });

  it("Day N의 시작은 N-1박째, 끝은 N박째 숙소다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "h2");
    confirmLodging(doc, "h1", [1], ctx());
    confirmLodging(doc, "h2", [2], ctx());
    const lodging = readLodging(doc, DAYS);
    expect(dayLodging(lodging, 1)).toEqual({ start: null, end: "h1" });
    expect(dayLodging(lodging, 2)).toEqual({ start: "h1", end: "h2" });
    expect(dayLodging(lodging, 3)).toEqual({ start: "h2", end: null });
  });
});

describe("동시 편집", () => {
  it("같은 밤에 다른 숙소를 동시에 확정하면 한 결과만 남고 두 문서가 같아진다", () => {
    const [a, b] = twoDocs("h1", "h2");

    confirmLodging(a, "h1", [1, 2], ctx("u1", 10));
    confirmLodging(b, "h2", [1], ctx("u2", 20));
    sync(a, b);

    expect(lodgingOf(a)).toEqual(lodgingOf(b));
    expect(nightsOf(a)).toEqual(nightsOf(b));
    const winner = nightsOf(a)[1];
    expect(["h1", "h2"]).toContain(winner);
    // 한 밤에 숙소는 하나다. 2박째는 겹치지 않아 그대로다.
    expect(nightsOf(a)[2]).toBe("h1");
    // 확정한 사람과 시각은 이긴 숙소와 한 값이라 섞이지 않는다.
    const stay = readLodging(a, DAYS).nights.get(1);
    expect(stay?.by).toBe(winner === "h1" ? "u1" : "u2");
    // 상태도 같다.
    expect(lodgingStates(readPins(a), readLodging(a, DAYS))).toEqual(
      lodgingStates(readPins(b), readLodging(b, DAYS)),
    );
  });

  it("확정하는 동안 남이 그 숙소를 지우면 그 밤은 빈 밤으로 읽고 탈락도 없다", () => {
    const [a, b] = twoDocs("h1", "h2");

    confirmLodging(a, "h1", [1, 2], ctx());
    deletePin(b, "h1", { participantId: "u1", origin: ORIGIN });
    sync(a, b);

    expect(lodgingOf(a)).toEqual(lodgingOf(b));
    // 값은 고아로 남지만 읽을 때 걸러진다.
    expect(Object.keys(lodgingOf(a)).sort()).toEqual(["1", "2"]);
    expect(nightsOf(a)).toEqual({});
    expect(nightsOf(b)).toEqual({});
    const states = lodgingStates(readPins(a), readLodging(a, DAYS));
    expect(Object.fromEntries(states)).toEqual({
      h2: { status: "candidate" },
    });
  });

  it("지우는 쪽이 먼저 확정을 함께 지워도, 동시에 다른 숙소로 바꾼 밤은 남는다", () => {
    const [a, b] = twoDocs("h1", "h2");
    confirmLodging(a, "h1", [1, 2], ctx());
    sync(a, b);

    deletePin(a, "h1", { participantId: "u1", origin: ORIGIN });
    confirmLodging(b, "h2", [2], ctx("u2"));
    sync(a, b);

    expect(lodgingOf(a)).toEqual(lodgingOf(b));
    expect(nightsOf(a)).toEqual({ 2: "h2" });
  });

  it("이미 확정한 밤을 넣어 다시 확정하는 동안 남이 다른 숙소로 확정해도 고른 밤들이 한 사람의 결과로 모인다", () => {
    for (const [first, second] of [
      [1, 2],
      [2, 1],
    ] as const) {
      const a = new Y.Doc();
      const b = new Y.Doc();
      a.clientID = first;
      b.clientID = second;
      addPin(a, "h1");
      addPin(a, "h2");
      confirmLodging(a, "h1", [1], ctx());
      sync(a, b);

      confirmLodging(a, "h1", [1, 2], ctx("u1"));
      confirmLodging(b, "h2", [1, 2], ctx("u2"));
      sync(a, b);

      expect(lodgingOf(a)).toEqual(lodgingOf(b));
      const nights = nightsOf(a);
      expect(nights[1]).toBe(nights[2]);
    }
  });

  it("확정하는 동안 남이 그 숙소의 카테고리를 바꾸면 빈 밤으로 읽고, 숙소로 되돌리면 돌아온다", () => {
    const [a, b] = twoDocs("h1", "h2");

    confirmLodging(a, "h1", [1, 2], ctx());
    setPinCategory(b, "h1", "food", ORIGIN);
    sync(a, b);

    expect(lodgingOf(a)).toEqual(lodgingOf(b));
    expect(nightsOf(a)).toEqual({});
    expect(nightsOf(b)).toEqual({});
    expect(
      Object.fromEntries(lodgingStates(readPins(a), readLodging(a, DAYS))),
    ).toEqual({ h2: { status: "candidate" } });

    setPinCategory(b, "h1", "lodging", ORIGIN);
    sync(a, b);
    expect(nightsOf(a)).toEqual({ 1: "h1", 2: "h1" });
  });

  it("되돌리는 동안 남이 그 밤을 다른 숙소로 바꾸면 남이 바꾼 값이 남는다", () => {
    const [a, b] = twoDocs("h1", "h2");
    confirmLodging(a, "h1", [1], ctx());
    sync(a, b);

    unconfirmLodging(a, "h1", [1], ORIGIN);
    confirmLodging(b, "h2", [1], ctx("u2"));
    sync(a, b);

    expect(lodgingOf(a)).toEqual(lodgingOf(b));
    expect(nightsOf(a)).toEqual({ 1: "h2" });
  });
});

describe("되돌리기", () => {
  it("여러 밤을 고른 확정은 되돌리기 한 번에 모두 돌아간다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    const undo = createTripUndo(doc);

    confirmLodging(doc, "h1", [1, 2], {
      participantId: "u1",
      origin: undo.origin,
    });
    expect(nightsOf(doc)).toEqual({ 1: "h1", 2: "h1" });

    expect(undo.undo()).toBe(true);
    expect(lodgingOf(doc)).toEqual({});
    expect(undo.redo()).toBe(true);
    expect(nightsOf(doc)).toEqual({ 1: "h1", 2: "h1" });
  });

  it("밤을 바꾼 확정을 되돌리면 앞 숙소로 돌아간다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    addPin(doc, "h2");
    const undo = createTripUndo(doc);
    const mine = { participantId: "u1", origin: undo.origin };
    confirmLodging(doc, "h1", [1], mine);
    confirmLodging(doc, "h2", [1], mine);

    expect(undo.undo()).toBe(true);
    expect(nightsOf(doc)).toEqual({ 1: "h1" });
  });

  it("남이 나중에 그 밤을 바꿨으면 내 되돌리기는 덮지 않는다", () => {
    const [a, b] = twoDocs("h1", "h2");
    const undo = createTripUndo(a);
    confirmLodging(a, "h1", [1], { participantId: "u1", origin: undo.origin });
    sync(a, b);
    confirmLodging(b, "h2", [1], ctx("u2"));
    sync(a, b);

    expect(undo.undo()).toBe(false);
    expect(nightsOf(a)).toEqual({ 1: "h2" });
  });
});

describe("구독", () => {
  it("숙소 확정과 핀이 바뀌면 부르고, 끄면 부르지 않는다", () => {
    const doc = new Y.Doc();
    addPin(doc, "h1");
    const listener = vi.fn();
    const off = observeLodging(doc, listener);

    confirmLodging(doc, "h1", [1], ctx());
    setPinCategory(doc, "h1", "food", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(2);

    off();
    setPinCategory(doc, "h1", "lodging", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
