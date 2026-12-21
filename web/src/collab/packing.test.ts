import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addPackingItem,
  deletePackingItem,
  EACH,
  observeLocalChanges,
  observePacking,
  PACKING_ITEMS_MAX,
  PACKING_TEXT_MAX,
  readPacking,
  renamePackingItem,
  setPacked,
  setPackingAssignee,
} from "./packing";
import { createDroppedPin, readPins } from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const ORIGIN = Symbol("test");

function sync(...docs: Y.Doc[]): void {
  for (const from of docs) {
    for (const to of docs) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
}

function add(doc: Y.Doc, id: string, text = id, each = false): void {
  addPackingItem(doc, { text, each }, { origin: ORIGIN, newId: () => id });
}

const check = (doc: Y.Doc, id: string, who: string, on = true, at = 1) =>
  setPacked(doc, id, on, { participantId: who, origin: ORIGIN, now: () => at });

const dump = (doc: Y.Doc) => {
  const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
  return {
    items: packingItems.toJSON(),
    assignees: packingAssignees.toJSON(),
    checks: packingChecks.toJSON(),
  };
};

/** 같은 내용에서 시작하는 문서 둘. 되돌리기는 a의 것이다 */
function twoDocs(
  setup: (doc: Y.Doc) => void,
  aWins: boolean,
): { a: Y.Doc; b: Y.Doc; undo: ReturnType<typeof createTripUndo> } {
  const a = new Y.Doc();
  const b = new Y.Doc();
  // 같은 키에 동시에 쓰면 clientID가 큰 쪽이 남는다. 두 경우를 모두 본다.
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  setup(a);
  sync(a, b);
  return { a, b, undo: createTripUndo(a) };
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(dump(a)).toEqual(dump(b));
  expect(readPacking(a)).toEqual(readPacking(b));
}

describe("준비물 넣기와 읽기", () => {
  it("넣은 순서대로 읽고, 글의 앞뒤 공백을 지운다", () => {
    const doc = new Y.Doc();
    add(doc, "z", " 버너 ");
    add(doc, "a", "여권", true);
    expect(readPacking(doc)).toEqual([
      { id: "z", text: "버너", assignee: null, packed: null, packedBy: [] },
      { id: "a", text: "여권", assignee: EACH, packed: null, packedBy: [] },
    ]);
  });

  it("빈 글과 긴 글은 던지고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    add(doc, "a");
    const before = dump(doc);
    for (const text of ["  ", "가".repeat(PACKING_TEXT_MAX + 1)]) {
      expect(() =>
        addPackingItem(doc, { text, each: false }, { origin: ORIGIN }),
      ).toThrow(RangeError);
      expect(() => renamePackingItem(doc, "a", text, ORIGIN)).toThrow(
        RangeError,
      );
    }
    expect(dump(doc)).toEqual(before);
  });

  it("상한이면 더 넣지 않는다. 동시에 넣어 넘은 것은 모두 읽고 지우면 다시 넣는다", () => {
    const { a, b } = twoDocs((doc) => {
      for (let i = 1; i < PACKING_ITEMS_MAX; i += 1) {
        add(doc, `i${i}`);
      }
    }, true);
    add(a, "a");
    add(b, "b");
    sync(a, b);
    expect(readPacking(a)).toHaveLength(PACKING_ITEMS_MAX + 1);
    const extra = { text: "더", each: false };
    expect(addPackingItem(a, extra, { origin: ORIGIN })).toBeNull();
    deletePackingItem(a, "a", ORIGIN);
    expect(addPackingItem(a, extra, { origin: ORIGIN })).toBeNull();
    deletePackingItem(a, "b", ORIGIN);
    expect(addPackingItem(a, extra, { origin: ORIGIN })).not.toBeNull();
  });

  it("모양이 틀린 값은 거르고, 순서 키가 틀리면 맨 뒤에 둔다", () => {
    const doc = new Y.Doc();
    const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
    packingItems.set("text", { order: "a0" });
    packingItems.set("string", "여권");
    packingItems.set("order", { text: "순서 없음", order: "!" });
    add(doc, "ok");
    packingAssignees.set("ok", 3);
    packingChecks.set("ok", true);
    packingChecks.set("ok:", 1);
    packingChecks.set(":u1", 1);
    expect(readPacking(doc)).toEqual([
      {
        id: "ok",
        text: "ok",
        assignee: null,
        packed: { by: null },
        packedBy: [],
      },
      {
        id: "order",
        text: "순서 없음",
        assignee: null,
        packed: null,
        packedBy: [],
      },
    ]);
    // 순서 키가 틀린 항목도 고치고 지울 수 있다
    expect(renamePackingItem(doc, "order", "고침", ORIGIN)).toBe(true);
    expect(readPacking(doc)[1]?.text).toBe("고침");
    expect(deletePackingItem(doc, "order", ORIGIN)).toBe(true);
  });

  it("없는 준비물을 고치면 false이고 쓰지 않는다", () => {
    const doc = new Y.Doc();
    const update = vi.fn();
    doc.on("update", update);
    expect(renamePackingItem(doc, "x", "글", ORIGIN)).toBe(false);
    expect(setPackingAssignee(doc, "x", "u1", ORIGIN)).toBe(false);
    expect(check(doc, "x", "u1")).toBe(false);
    expect(deletePackingItem(doc, "x", ORIGIN)).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("이미 그 값이면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    add(doc, "a", "여권");
    setPackingAssignee(doc, "a", "u1", ORIGIN);
    check(doc, "a", "u1");
    const update = vi.fn();
    doc.on("update", update);
    renamePackingItem(doc, "a", " 여권 ", ORIGIN);
    setPackingAssignee(doc, "a", "u1", ORIGIN);
    check(doc, "a", "u2");
    expect(update).not.toHaveBeenCalled();
    expect(readPacking(doc)[0]?.packed).toEqual({ by: "u1" });
  });
});

describe("준비물 체크", () => {
  it("함께 챙길 것은 하나이고, 남이 한 체크도 취소한다", () => {
    const doc = new Y.Doc();
    add(doc, "a");
    check(doc, "a", "u1");
    expect(dump(doc).checks).toEqual({ a: { by: "u1", at: 1 } });
    check(doc, "a", "u2", false);
    expect(dump(doc).checks).toEqual({});
  });

  it("각자 챙길 것은 내 체크만 바꾼다", () => {
    const doc = new Y.Doc();
    add(doc, "a", "여권", true);
    check(doc, "a", "u2");
    check(doc, "a", "u1");
    expect(readPacking(doc)[0]?.packedBy).toEqual(["u1", "u2"]);
    check(doc, "a", "u1", false);
    expect(dump(doc).checks).toEqual({ "a:u2": 1 });
  });

  it("함께와 각자를 바꾸면 그 종류의 체크만 읽고, 다시 바꾸면 돌아온다", () => {
    const doc = new Y.Doc();
    add(doc, "a");
    check(doc, "a", "u1");
    setPackingAssignee(doc, "a", EACH, ORIGIN);
    expect(readPacking(doc)[0]).toMatchObject({ packed: null, packedBy: [] });
    check(doc, "a", "u2");
    setPackingAssignee(doc, "a", "u3", ORIGIN);
    expect(readPacking(doc)[0]).toMatchObject({
      packed: { by: "u1" },
      packedBy: [],
    });
  });

  it("id가 앞부분만 같은 준비물의 체크는 지우지 않는다", () => {
    const doc = new Y.Doc();
    add(doc, "a", "a", true);
    add(doc, "ab", "ab", true);
    check(doc, "a", "u1");
    check(doc, "ab", "u1");
    deletePackingItem(doc, "a", ORIGIN);
    expect(dump(doc).checks).toEqual({ "ab:u1": 1 });
  });
});

describe.each([true, false])("동시에 고칠 때 (a가 이김: %s)", (aWins) => {
  it("둘이 동시에 넣으면 둘 다 남고 순서가 같다", () => {
    const { a, b } = twoDocs(() => undefined, aWins);
    add(a, "y", "여권");
    add(b, "x", "여권");
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a).map((i) => i.id)).toEqual(["x", "y"]);
  });

  it("각자 챙길 것을 둘이 체크하면 둘 다 남고, 되돌리면 내 것만 빠진다", () => {
    const { a, b, undo } = twoDocs((doc) => add(doc, "i", "여권", true), aWins);
    setPacked(a, "i", true, { participantId: "u1", origin: undo.origin });
    check(b, "i", "u2");
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]?.packedBy).toEqual(["u1", "u2"]);
    expect(undo.undo()).toBe(true);
    expect(readPacking(a)[0]?.packedBy).toEqual(["u2"]);
  });

  it("함께 챙길 것을 둘이 체크하면 한 사람만 남고, 남은 사람이 되돌릴 때만 풀린다", () => {
    const { a, b, undo } = twoDocs((doc) => add(doc, "i"), aWins);
    setPacked(a, "i", true, { participantId: "u1", origin: undo.origin });
    check(b, "i", "u2");
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]?.packed).toEqual({ by: aWins ? "u1" : "u2" });
    expect(undo.undo()).toBe(aWins);
    expect(readPacking(a)[0]?.packed).toEqual(aWins ? null : { by: "u2" });
  });

  it("둘이 동시에 맡으면 한 사람만 남는다", () => {
    const { a, b } = twoDocs((doc) => add(doc, "i"), aWins);
    setPackingAssignee(a, "i", "u1", ORIGIN);
    setPackingAssignee(b, "i", EACH, ORIGIN);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]?.assignee).toBe(aWins ? "u1" : EACH);
  });

  it("비우기와 맡기가 겹치면 맡은 사람이 남는다", () => {
    const { a, b } = twoDocs((doc) => {
      add(doc, "i");
      setPackingAssignee(doc, "i", "u3", ORIGIN);
    }, aWins);
    setPackingAssignee(a, "i", null, ORIGIN);
    setPackingAssignee(b, "i", "u2", ORIGIN);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]?.assignee).toBe("u2");
  });

  it("글 고치기와 맡기는 둘 다 남는다", () => {
    const { a, b } = twoDocs((doc) => add(doc, "i"), aWins);
    renamePackingItem(a, "i", "고침", ORIGIN);
    setPackingAssignee(b, "i", "u2", ORIGIN);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]).toMatchObject({ text: "고침", assignee: "u2" });
  });

  it("각자로 바꾸는 동안 남이 함께 체크하면, 각자의 체크로 세지 않는다", () => {
    const { a, b } = twoDocs((doc) => add(doc, "i"), aWins);
    setPackingAssignee(a, "i", EACH, ORIGIN);
    check(b, "i", "u2");
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]).toMatchObject({ packed: null, packedBy: [] });
  });

  it("지우는 동안 남이 맡고 체크해도 지워지고, 되돌리면 남의 것까지 보인다", () => {
    const { a, b, undo } = twoDocs((doc) => add(doc, "i"), aWins);
    deletePackingItem(a, "i", undo.origin);
    setPackingAssignee(b, "i", "u2", ORIGIN);
    check(b, "i", "u2");
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)).toEqual([]);
    expect(undo.undo()).toBe(true);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]).toMatchObject({
      text: "i",
      assignee: "u2",
      packed: { by: "u2" },
    });
  });

  it("지우는 동안 남이 글을 고치면 고친 글로 남고, 되돌리면 맡은 사람과 체크가 돌아온다", () => {
    const { a, b, undo } = twoDocs((doc) => {
      add(doc, "i");
      setPackingAssignee(doc, "i", "u3", ORIGIN);
      check(doc, "i", "u3");
    }, aWins);
    deletePackingItem(a, "i", undo.origin);
    renamePackingItem(b, "i", "고침", ORIGIN);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(a)[0]).toMatchObject({
      text: "고침",
      assignee: null,
      packed: null,
    });
    expect(undo.undo()).toBe(true);
    expect(readPacking(a)[0]).toMatchObject({
      text: "고침",
      assignee: "u3",
      packed: { by: "u3" },
    });
  });

  it("둘이 동시에 지워도 한쪽이 되돌리면 온전히 돌아온다", () => {
    const { a, b, undo } = twoDocs((doc) => {
      add(doc, "i", "여권", true);
      check(doc, "i", "u3");
    }, aWins);
    deletePackingItem(a, "i", undo.origin);
    deletePackingItem(b, "i", ORIGIN);
    sync(a, b);
    expect(dump(a)).toEqual({ items: {}, assignees: {}, checks: {} });
    expect(undo.undo()).toBe(true);
    sync(a, b);
    expectSame(a, b);
    expect(readPacking(b)[0]).toMatchObject({
      text: "여권",
      assignee: EACH,
      packedBy: ["u3"],
    });
  });
});

describe("되돌리기와 알림", () => {
  it("각자 챙길 것을 넣고 지우는 것은 저마다 한 단계다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    const id = addPackingItem(
      doc,
      { text: "여권", each: true },
      { origin: undo.origin },
    )!;
    setPacked(doc, id, true, { participantId: "u1", origin: undo.origin });
    deletePackingItem(doc, id, undo.origin);
    undo.undo();
    expect(readPacking(doc)[0]).toMatchObject({
      assignee: EACH,
      packedBy: ["u1"],
    });
    undo.undo();
    expect(readPacking(doc)[0]?.packedBy).toEqual([]);
    undo.undo();
    expect(dump(doc)).toEqual({ items: {}, assignees: {}, checks: {} });
    expect(undo.canUndo()).toBe(false);
    undo.redo();
    expect(readPacking(doc)).toHaveLength(1);
  });

  it("각자로 넣은 뒤 남이 글을 고치고 내가 넣기를 되돌리면, 준비물과 체크는 남고 종류만 함께가 된다", () => {
    for (const aWins of [true, false]) {
      const { a, b, undo } = twoDocs(() => undefined, aWins);
      addPackingItem(
        a,
        { text: "여건", each: true },
        { origin: undo.origin, newId: () => "passport" },
      );
      sync(a, b);
      check(b, "passport", "u2");
      renamePackingItem(b, "passport", "여권", ORIGIN);
      sync(a, b);
      undo.undo();
      sync(a, b);
      expect(dump(a)).toEqual(dump(b));
      expect(readPacking(a)).toMatchObject([{ text: "여권", assignee: null }]);
      setPackingAssignee(b, "passport", EACH, ORIGIN);
      expect(readPacking(b)[0]?.packedBy).toEqual(["u2"]);
    }
  });

  it("내가 고친 뒤 남이 지운 준비물은 고치기를 되돌리면 옛 글로 돌아온다", () => {
    for (const aWins of [true, false]) {
      const { a, b, undo } = twoDocs((doc) => add(doc, "버너"), aWins);
      renamePackingItem(a, "버너", "버너 2개", undo.origin);
      sync(a, b);
      deletePackingItem(b, "버너", ORIGIN);
      sync(a, b);
      undo.undo();
      sync(a, b);
      expect(dump(a)).toEqual(dump(b));
      expect(readPacking(a).map((i) => i.text)).toEqual(["버너"]);
    }
  });

  it("lastStep은 새 동작을 하면 달라지고, 되돌리면 앞 단계로 돌아온다", () => {
    const { a, undo } = twoDocs((doc) => add(doc, "버너"), true);
    expect(undo.lastStep()).toBeNull();
    renamePackingItem(a, "버너", "버너 2개", undo.origin);
    const first = undo.lastStep();
    deletePackingItem(a, "버너", undo.origin);
    expect(undo.lastStep()).not.toBe(first);
    undo.undo();
    expect(undo.lastStep()).toBe(first);
  });

  it("핀과 같은 되돌리기에 차례로 담긴다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    createDroppedPin(
      doc,
      { position: { lat: 37, lng: 127 } },
      { participantId: "u1", origin: undo.origin },
    );
    addPackingItem(doc, { text: "여권", each: false }, { origin: undo.origin });
    undo.undo();
    expect(readPacking(doc)).toEqual([]);
    expect(readPins(doc)).toHaveLength(1);
  });

  it("observePacking은 세 맵의 변경을 알리고, 끄면 조용하다", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const off = observePacking(doc, listener);
    add(doc, "a");
    setPackingAssignee(doc, "a", "u1", ORIGIN);
    check(doc, "a", "u1");
    expect(listener).toHaveBeenCalledTimes(3);
    off();
    deletePackingItem(doc, "a", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("observeLocalChanges는 내 변경과 되돌리기만 알린다", () => {
    const { a, b, undo } = twoDocs(() => undefined, true);
    const listener = vi.fn();
    observeLocalChanges(a, listener);
    add(b, "b");
    sync(a, b);
    expect(listener).not.toHaveBeenCalled();
    addPackingItem(a, { text: "a", each: false }, { origin: undo.origin });
    expect(listener).toHaveBeenCalledTimes(1);
    undo.undo();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
