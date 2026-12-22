import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { WON_MAX } from "./money";
import {
  confirmPayment,
  deletePayment,
  observePayments,
  PAYMENTS_MAX,
  readPayments,
  recordPayment,
  type PaymentContext,
} from "./payments";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

// 정산대로 보낸 돈(결정 0100). 문서 두 개로 동시에 적고 지우는 것을 흉내 낸다.

const ORIGIN = Symbol("test");

function sync(...docs: Y.Doc[]): void {
  for (const from of docs) {
    for (const to of docs) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
}

const ctx = (
  participantId: string,
  at = 1_000,
  origin: object | symbol = ORIGIN,
): PaymentContext => ({ origin, participantId, now: () => at });

const line = { from: "u2", to: "u1", won: 13_000 };

const dump = (doc: Y.Doc) => tripMaps(doc).payments.toJSON();

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(dump(a)).toEqual(dump(b));
  expect(readPayments(a)).toEqual(readPayments(b));
}

/** 같은 문서 둘. 같은 키에 동시에 쓰면 clientID가 큰 쪽이 남는다. 두 경우를 모두 본다 */
function twoDocs(aWins: boolean) {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  return { a, b };
}

describe("보낸 돈 적기와 읽기", () => {
  it("키는 보낸 사람, 받은 사람, 차례이고 값은 금액, 적은 사람, 시각이다", () => {
    const doc = new Y.Doc();
    expect(recordPayment(doc, line, ctx("u2", 5_000))).toBe("u2:u1:1");
    expect(dump(doc)).toEqual({
      "u2:u1:1": { won: 13_000, by: "u2", at: 5_000 },
    });
    expect(readPayments(doc)).toEqual([
      {
        id: "u2:u1:1",
        from: "u2",
        to: "u1",
        won: 13_000,
        by: "u2",
        at: 5_000,
        received: null,
      },
    ]);
  });

  it("받은 사람이 적으면 처음부터 받았다고 쓴다. 다른 사람이 적으면 확인 전이다", () => {
    const doc = new Y.Doc();
    recordPayment(doc, line, ctx("u1", 5_000));
    recordPayment(doc, { from: "u3", to: "u1", won: 4_000 }, ctx("u9", 6_000));
    expect(readPayments(doc).map((p) => [p.id, p.by, p.received])).toEqual([
      ["u2:u1:1", "u1", 5_000],
      ["u3:u1:1", "u9", null],
    ]);
  });

  it("같은 두 사람 사이는 차례가 하나씩 늘고, 방향이 다르면 따로 센다", () => {
    const doc = new Y.Doc();
    expect(recordPayment(doc, line, ctx("u2"))).toBe("u2:u1:1");
    expect(recordPayment(doc, line, ctx("u2"))).toBe("u2:u1:2");
    expect(
      recordPayment(doc, { ...line, from: "u1", to: "u2" }, ctx("u1")),
    ).toBe("u1:u2:1");
  });

  it("값을 읽을 수 없는 키도 차례로 센다. 덮어쓰지 않는다", () => {
    const doc = new Y.Doc();
    tripMaps(doc).payments.set("u2:u1:4", { won: "망가진 값" });
    expect(recordPayment(doc, line, ctx("u2"))).toBe("u2:u1:5");
    expect(tripMaps(doc).payments.get("u2:u1:4")).toEqual({ won: "망가진 값" });
  });

  it("맨 뒤 차례를 지우면 그 차례를 다시 쓰고, 앞 차례를 지우면 이어서 센다", () => {
    const doc = new Y.Doc();
    recordPayment(doc, line, ctx("u2"));
    recordPayment(doc, line, ctx("u2"));
    deletePayment(doc, "u2:u1:2", ORIGIN);
    expect(recordPayment(doc, line, ctx("u2"))).toBe("u2:u1:2");
    deletePayment(doc, "u2:u1:1", ORIGIN);
    expect(recordPayment(doc, line, ctx("u2"))).toBe("u2:u1:3");
  });

  it("적은 시각 순서로 읽고, 시각이 같으면 키 순서다", () => {
    const doc = new Y.Doc();
    recordPayment(doc, { ...line, from: "u3" }, ctx("u3", 2_000));
    recordPayment(doc, line, ctx("u2", 2_000));
    recordPayment(doc, { ...line, from: "u4" }, ctx("u4", 1_000));
    expect(readPayments(doc).map((p) => p.id)).toEqual([
      "u4:u1:1",
      "u2:u1:1",
      "u3:u1:1",
    ]);
  });

  it("틀린 키와 값은 읽지 않고, 확인 시각만 틀리면 확인 전으로 읽는다", () => {
    const doc = new Y.Doc();
    const map = tripMaps(doc).payments;
    const good = { won: 1_000, by: "u2", at: 1 };
    map.set("u2:u1", good);
    map.set("u2:u2:1", good);
    map.set("u2:u1:0", good);
    map.set("u2:u1:01", good);
    map.set(":u1:1", good);
    map.set("u2:u1:x:1", good);
    map.set("u3:u1:1", { ...good, won: 0 });
    map.set("u3:u1:2", { ...good, won: WON_MAX + 1 });
    map.set("u3:u1:3", { ...good, won: 1.5 });
    map.set("u3:u1:4", { ...good, by: "" });
    map.set("u3:u1:5", { ...good, at: "어제" });
    map.set("u3:u1:6", 1_000);
    map.set("u4:u1:1", { ...good, received: "방금" });
    expect(readPayments(doc).map((p) => [p.id, p.received])).toEqual([
      ["u4:u1:1", null],
    ]);
  });

  it("틀린 입력은 던지고 쓰지 않는다", () => {
    const doc = new Y.Doc();
    expect(() => recordPayment(doc, { ...line, to: "u2" }, ctx("u2"))).toThrow(
      RangeError,
    );
    expect(() =>
      recordPayment(doc, { ...line, from: "a:b" }, ctx("u2")),
    ).toThrow(RangeError);
    expect(() => recordPayment(doc, { ...line, won: 0 }, ctx("u2"))).toThrow(
      RangeError,
    );
    expect(() =>
      recordPayment(doc, { ...line, won: WON_MAX + 1 }, ctx("u2")),
    ).toThrow(RangeError);
    expect(() => recordPayment(doc, line, ctx(""))).toThrow(RangeError);
    expect(dump(doc)).toEqual({});
  });

  it(`${PAYMENTS_MAX}개가 있으면 더 적지 않는다`, () => {
    const doc = new Y.Doc();
    for (let i = 0; i < PAYMENTS_MAX; i += 1) {
      recordPayment(doc, line, ctx("u2"));
    }
    expect(recordPayment(doc, line, ctx("u2"))).toBeNull();
    expect(readPayments(doc)).toHaveLength(PAYMENTS_MAX);
  });

  it("바뀌면 알린다", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const stop = observePayments(doc, listener);
    recordPayment(doc, line, ctx("u2"));
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    deletePayment(doc, "u2:u1:1", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("받았어요와 지우기", () => {
  it("받은 사람만 받았다고 하고, 값을 통째로 다시 쓴다", () => {
    const doc = new Y.Doc();
    recordPayment(doc, line, ctx("u2", 1_000));
    expect(confirmPayment(doc, "u2:u1:1", ctx("u2", 2_000))).toBe(false);
    expect(confirmPayment(doc, "u2:u1:1", ctx("u3", 2_000))).toBe(false);
    expect(confirmPayment(doc, "u2:u1:1", ctx("u1", 3_000))).toBe(true);
    expect(dump(doc)).toEqual({
      "u2:u1:1": { won: 13_000, by: "u2", at: 1_000, received: 3_000 },
    });
    // 이미 받았으면 시각을 바꾸지 않는다.
    expect(confirmPayment(doc, "u2:u1:1", ctx("u1", 4_000))).toBe(false);
    expect(confirmPayment(doc, "u9:u1:1", ctx("u1"))).toBe(false);
  });

  it("없는 기록은 지우지 않고 false다", () => {
    const doc = new Y.Doc();
    expect(deletePayment(doc, "u2:u1:1", ORIGIN)).toBe(false);
    tripMaps(doc).payments.set("u2:u1:1", { won: 0 });
    expect(deletePayment(doc, "u2:u1:1", ORIGIN)).toBe(false);
  });

  it("적기와 지우기는 저마다 되돌리기 한 단계다. 받았어요는 되돌리기에 담기지 않는다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    recordPayment(doc, line, ctx("u2", 1_000, undo.origin));
    confirmPayment(doc, "u2:u1:1", ctx("u1", 2_000));
    deletePayment(doc, "u2:u1:1", undo.origin);
    expect(readPayments(doc)).toEqual([]);

    // 지우기를 되돌리면 받았다고 한 채로 돌아온다.
    expect(undo.undo()).toBe(true);
    expect(readPayments(doc)[0]?.received).toBe(2_000);
    // 적기의 단계는 확인이 값을 다시 써서 효과가 없다.
    expect(undo.undo()).toBe(false);
    expect(readPayments(doc)[0]?.received).toBe(2_000);
  });

  it("다음 차례가 차례 규칙을 넘으면 쓰지 않고 null이다", () => {
    const doc = new Y.Doc();
    tripMaps(doc).payments.set("u2:u1:999999999999999", {
      won: 1_000,
      by: "u2",
      at: 1,
    });
    expect(recordPayment(doc, line, ctx("u2"))).toBeNull();
    expect(Object.keys(dump(doc))).toEqual(["u2:u1:999999999999999"]);
    // 다른 두 사람 사이는 적는다.
    expect(recordPayment(doc, { ...line, from: "u3" }, ctx("u3"))).toBe(
      "u3:u1:1",
    );
  });
});

describe("보낸 돈과 되돌리기", () => {
  it("받았다고 한 뒤 남이 지우면 받은 사람의 되돌리기가 기록을 되살리지 않는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const undoB = createTripUndo(b);
    recordPayment(a, line, ctx("u2", 1_000));
    sync(a, b);
    confirmPayment(b, "u2:u1:1", ctx("u1", 2_000));
    sync(a, b);
    deletePayment(a, "u2:u1:1", ORIGIN);
    sync(a, b);
    expect(undoB.undo()).toBe(false);
    sync(a, b);
    expectSame(a, b);
    expect(readPayments(a)).toEqual([]);
  });

  it("지운 뒤 남이 같은 차례로 새로 적으면 지운 사람의 되돌리기가 옛 기록을 되살리지 않는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const undoA = createTripUndo(a);
    recordPayment(a, line, ctx("u2", 1_000));
    sync(a, b);
    deletePayment(a, "u2:u1:1", undoA.origin);
    sync(a, b);
    recordPayment(b, { ...line, won: 5_000 }, ctx("u1", 3_000));
    sync(a, b);
    undoA.undo();
    sync(a, b);
    expectSame(a, b);
    expect(readPayments(a)).toEqual([
      expect.objectContaining({ id: "u2:u1:1", won: 5_000, by: "u1" }),
    ]);
  });
});

describe("보낸 돈 동시 편집", () => {
  for (const aWins of [true, false]) {
    const who = aWins ? "a" : "b";

    it(`보낸 사람과 받은 사람이 같은 줄을 동시에 누르면 한 기록만 남는다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2", 1_000));
      recordPayment(b, line, ctx("u1", 1_200));
      sync(a, b);
      expectSame(a, b);
      const [only, ...rest] = readPayments(a);
      expect(rest).toEqual([]);
      expect(only).toMatchObject({ id: "u2:u1:1", won: 13_000 });
      // 적은 사람과 확인은 이긴 쪽의 것이다.
      expect([only?.by, only?.received]).toEqual(
        aWins ? ["u2", null] : ["u1", 1_200],
      );
    });

    it(`금액이 다르게 보인 두 화면이 동시에 눌러도 한 기록이다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2"));
      recordPayment(b, { ...line, won: 15_000 }, ctx("u1"));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.won)).toEqual([
        aWins ? 13_000 : 15_000,
      ]);
    });

    it(`이미 보낸 돈이 있어도 같은 줄을 동시에 누르면 한 기록이다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2", 1_000));
      sync(a, b);
      recordPayment(a, { ...line, won: 2_000 }, ctx("u2", 2_000));
      recordPayment(b, { ...line, won: 2_000 }, ctx("u1", 2_100));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.id)).toEqual(["u2:u1:1", "u2:u1:2"]);
    });

    it(`받은 사람이 확인하는 동안 남이 지우면 확인이 이겨 기록이 남는다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2", 1_000));
      sync(a, b);
      deletePayment(a, "u2:u1:1", ORIGIN);
      confirmPayment(b, "u2:u1:1", ctx("u1", 3_000));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a)).toEqual([
        expect.objectContaining({ id: "u2:u1:1", by: "u2", received: 3_000 }),
      ]);
    });

    it(`둘이 같은 기록을 동시에 지우면 사라진다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2"));
      sync(a, b);
      deletePayment(a, "u2:u1:1", ORIGIN);
      deletePayment(b, "u2:u1:1", ORIGIN);
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a)).toEqual([]);
    });

    it(`서로 다른 두 사람 사이의 돈은 동시에 적어도 둘 다 남는다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2", 1_000));
      recordPayment(b, { from: "u3", to: "u1", won: 4_000 }, ctx("u3", 1_000));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.id)).toEqual(["u2:u1:1", "u3:u1:1"]);
    });

    it(`반대 방향을 동시에 적으면 둘 다 남는다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      recordPayment(a, line, ctx("u2", 1_000));
      recordPayment(b, { ...line, from: "u1", to: "u2" }, ctx("u1", 1_000));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.id)).toEqual(["u1:u2:1", "u2:u1:1"]);
    });

    it(`같은 줄을 동시에 누른 뒤 되돌리면 이긴 쪽만 그 기록을 지운다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      const undoA = createTripUndo(a);
      recordPayment(a, line, ctx("u2", 1_000, undoA.origin));
      recordPayment(b, line, ctx("u1", 1_200));
      sync(a, b);
      // 한 키라서 a가 이겼으면 b가 적은 것도 함께 사라진다(결정 0100의 감수하는 것).
      undoA.undo();
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.by)).toEqual(aWins ? [] : ["u1"]);
    });

    it(`받았어요와 지우기가 겹친 뒤 되돌려도 확인된 기록은 그대로다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      const undoA = createTripUndo(a);
      const undoB = createTripUndo(b);
      recordPayment(a, line, ctx("u2", 1_000));
      sync(a, b);
      deletePayment(a, "u2:u1:1", undoA.origin);
      confirmPayment(b, "u2:u1:1", ctx("u1", 3_000));
      sync(a, b);
      expect(undoB.undo()).toBe(false);
      // 지운 사람의 되돌리기는 남이 쓴 확인을 덮지 않는다.
      undoA.undo();
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a)).toEqual([
        expect.objectContaining({ id: "u2:u1:1", received: 3_000 }),
      ]);
    });

    it(`지운 기록을 되돌리는 동안 남이 같은 차례로 적으면 한 기록이다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      const undoA = createTripUndo(a);
      recordPayment(a, line, ctx("u2", 1_000));
      sync(a, b);
      deletePayment(a, "u2:u1:1", undoA.origin);
      sync(a, b);
      expect(undoA.undo()).toBe(true);
      recordPayment(b, { ...line, won: 5_000 }, ctx("u1", 3_000));
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a)).toHaveLength(1);
      expect(readPayments(a)[0]?.won).toBe(aWins ? 13_000 : 5_000);
    });

    it(`내 적기를 되돌려도 남이 적은 다른 기록은 남는다 (${who}가 이김)`, () => {
      const { a, b } = twoDocs(aWins);
      const undo = createTripUndo(a);
      recordPayment(a, line, ctx("u2", 1_000, undo.origin));
      recordPayment(b, { from: "u3", to: "u1", won: 4_000 }, ctx("u3"));
      sync(a, b);
      expect(undo.undo()).toBe(true);
      sync(a, b);
      expectSame(a, b);
      expect(readPayments(a).map((p) => p.id)).toEqual(["u3:u1:1"]);
    });
  }
});
