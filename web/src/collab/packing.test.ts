import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addPackingItem,
  addPackingItems,
  compareGroups,
  deletePackingItem,
  EACH,
  editPackingItem,
  movePackingItem,
  observeLocalChanges,
  observePacking,
  PACKING_COUNT_MAX,
  PACKING_GROUP_MAX,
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
  const {
    packingItems,
    packingAssignees,
    packingChecks,
    packingPositions,
    packingCounts,
  } = tripMaps(doc);
  return {
    items: packingItems.toJSON(),
    assignees: packingAssignees.toJSON(),
    checks: packingChecks.toJSON(),
    positions: packingPositions.toJSON(),
    counts: packingCounts.toJSON(),
  };
};

const EMPTY = {
  items: {},
  assignees: {},
  checks: {},
  positions: {},
  counts: {},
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
      {
        id: "z",
        text: "버너",
        group: null,
        count: 1,
        assignee: null,
        packed: null,
        packedBy: [],
      },
      {
        id: "a",
        text: "여권",
        group: null,
        count: 1,
        assignee: EACH,
        packed: null,
        packedBy: [],
      },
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
        group: null,
        count: 1,
        assignee: null,
        packed: { by: null },
        packedBy: [],
      },
      {
        id: "order",
        text: "순서 없음",
        group: null,
        count: 1,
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
    expect(dump(a)).toEqual(EMPTY);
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
    expect(dump(doc)).toEqual(EMPTY);
    expect(undo.canUndo()).toBe(false);
    undo.redo();
    expect(readPacking(doc)).toHaveLength(1);
  });

  it("각자로 넣은 뒤 남이 글을 고치고 내가 넣기를 되돌리면, 준비물과 체크는 남고 종류, 묶음, 개수만 빠진다", () => {
    for (const aWins of [true, false]) {
      const { a, b, undo } = twoDocs(() => undefined, aWins);
      addPackingItem(
        a,
        { text: "여건", each: true, group: "서류", count: 2 },
        { origin: undo.origin, newId: () => "passport" },
      );
      sync(a, b);
      check(b, "passport", "u2");
      renamePackingItem(b, "passport", "여권", ORIGIN);
      sync(a, b);
      undo.undo();
      sync(a, b);
      expect(dump(a)).toEqual(dump(b));
      expect(readPacking(a)).toMatchObject([
        { text: "여권", assignee: null, group: null, count: 1 },
      ]);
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

  it("observePacking은 다섯 맵의 변경을 알리고, 끄면 조용하다", () => {
    const doc = new Y.Doc();
    const listener = vi.fn();
    const off = observePacking(doc, listener);
    add(doc, "a");
    // 글과 자리 두 맵
    expect(listener).toHaveBeenCalledTimes(2);
    setPackingAssignee(doc, "a", "u1", ORIGIN);
    check(doc, "a", "u1");
    editPackingItem(doc, "a", { count: 2 }, ORIGIN);
    expect(listener).toHaveBeenCalledTimes(5);
    off();
    deletePackingItem(doc, "a", ORIGIN);
    expect(listener).toHaveBeenCalledTimes(5);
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

// 묶음, 순서, 개수, 여러 개 넣기(결정 0098)

function addTo(doc: Y.Doc, id: string, group: string | null, text = id): void {
  addPackingItem(
    doc,
    { text, each: false, group },
    { origin: ORIGIN, newId: () => id },
  );
}

const layout = (doc: Y.Doc) =>
  readPacking(doc).map((item) => `${item.group ?? "-"}:${item.id}`);

const move = (
  doc: Y.Doc,
  id: string,
  group: string | null,
  before: string | null,
  after: string | null,
  origin: symbol = ORIGIN,
) => movePackingItem(doc, id, { group, before, after }, origin);

const orderOf = (doc: Y.Doc, id: string) =>
  (tripMaps(doc).packingPositions.get(id) as { order: string }).order;

describe("여러 개 넣기", () => {
  it("한 트랜잭션에 차례로 넣고, 되돌리기 한 번에 모두 빠진다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    let n = 0;
    const added = addPackingItems(
      doc,
      [
        { text: "양말", each: true, group: "옷", count: 3 },
        { text: "잠옷", each: true, group: " 옷 " },
        { text: "버너", each: false },
      ],
      { origin: undo.origin, newId: () => `n${(n += 1)}` },
    );
    expect(added).toEqual(["n1", "n2", "n3"]);
    expect(readPacking(doc)).toMatchObject([
      { id: "n1", text: "양말", group: "옷", count: 3, assignee: EACH },
      { id: "n2", text: "잠옷", group: "옷", count: 1, assignee: EACH },
      { id: "n3", text: "버너", group: null, count: 1, assignee: null },
    ]);
    expect(undo.undo()).toBe(true);
    expect(dump(doc)).toEqual(EMPTY);
    expect(undo.canUndo()).toBe(false);
  });

  it("남은 자리만큼 앞에서부터 넣고, 자리가 없으면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    for (let i = 0; i < PACKING_ITEMS_MAX - 2; i += 1) {
      add(doc, `i${i}`);
    }
    const inputs = ["가", "나", "다"].map((text) => ({ text, each: false }));
    const added = addPackingItems(doc, inputs, { origin: ORIGIN });
    expect(added).toHaveLength(2);
    expect(
      readPacking(doc)
        .slice(-2)
        .map((i) => i.text),
    ).toEqual(["가", "나"]);
    const update = vi.fn();
    doc.on("update", update);
    expect(addPackingItems(doc, inputs, { origin: ORIGIN })).toEqual([]);
    expect(update).not.toHaveBeenCalled();
  });

  it("하나라도 틀리면 아무것도 쓰지 않고 던진다", () => {
    const doc = new Y.Doc();
    const ok = { text: "양말", each: false };
    for (const wrong of [
      { text: " ", each: false },
      { text: "모자", each: false, group: "가".repeat(PACKING_GROUP_MAX + 1) },
      { text: "모자", each: false, count: 0 },
      { text: "모자", each: false, count: PACKING_COUNT_MAX + 1 },
      { text: "모자", each: false, count: 1.5 },
    ]) {
      expect(() =>
        addPackingItems(doc, [ok, wrong], { origin: ORIGIN }),
      ).toThrow(RangeError);
    }
    expect(() =>
      addPackingItems(doc, [ok, ok], { origin: ORIGIN, newId: () => "same" }),
    ).toThrow(RangeError);
    expect(dump(doc)).toEqual(EMPTY);
  });
});

describe("묶음과 순서", () => {
  it("묶음은 가나다 순서이고 묶음 없음은 맨 뒤다. 묶음 안은 넣은 순서다", () => {
    const doc = new Y.Doc();
    addTo(doc, "a", null);
    addTo(doc, "b", "옷");
    addTo(doc, "c", "서류");
    addTo(doc, "d", "옷");
    addTo(doc, "e", " 서류 ");
    addTo(doc, "f", "  ");
    expect(layout(doc)).toEqual([
      "서류:c",
      "서류:e",
      "옷:b",
      "옷:d",
      "-:a",
      "-:f",
    ]);
    expect(["옷", null, "서류", "가방"].sort(compareGroups)).toEqual([
      "가방",
      "서류",
      "옷",
      null,
    ]);
  });

  it("자리 값이 없거나 틀리면 묶음 없이 처음 자리에 둔다", () => {
    const doc = new Y.Doc();
    const { packingItems, packingPositions } = tripMaps(doc);
    // 0098 전의 준비물과 예전 화면이 넣은 준비물에는 자리 값이 없다
    packingItems.set("old1", { text: "예전 1", order: "a0" });
    packingItems.set("old2", { text: "예전 2", order: "a2" });
    addTo(doc, "new", null);
    packingItems.set("bad", { text: "틀린 자리", order: "a1" });
    packingPositions.set("bad", { group: "옷", order: "!" });
    packingItems.set("long", { text: "긴 묶음", order: "a9" });
    packingPositions.set("long", { group: "가".repeat(21), order: "a4" });
    expect(layout(doc)).toEqual([
      "-:old1",
      "-:bad",
      "-:old2",
      "-:new",
      "-:long",
    ]);
    // 예전 화면은 처음 자리로 줄을 세운다. 새 준비물도 전체의 맨 뒤에 처음 자리를 짓는다
    expect((packingItems.get("new") as { order: string }).order > "a2").toBe(
      true,
    );
  });

  it("묶음을 바꾸면 새 묶음의 맨 뒤로 가고, 같은 값이면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    addTo(doc, "a", "옷");
    addTo(doc, "b", "옷");
    addTo(doc, "c", "서류");
    expect(editPackingItem(doc, "c", { group: "옷" }, ORIGIN)).toBe(true);
    expect(layout(doc)).toEqual(["옷:a", "옷:b", "옷:c"]);
    editPackingItem(doc, "a", { group: "" }, ORIGIN);
    expect(layout(doc)).toEqual(["옷:b", "옷:c", "-:a"]);
    const update = vi.fn();
    doc.on("update", update);
    editPackingItem(doc, "a", { group: null, text: " a ", count: 1 }, ORIGIN);
    editPackingItem(doc, "b", { group: " 옷 " }, ORIGIN);
    expect(update).not.toHaveBeenCalled();
    expect(editPackingItem(doc, "x", { count: 2 }, ORIGIN)).toBe(false);
  });

  it("개수는 2~99만 적고 1이면 지운다. 틀린 값은 1개로 읽는다", () => {
    const doc = new Y.Doc();
    const { packingCounts } = tripMaps(doc);
    add(doc, "a");
    editPackingItem(doc, "a", { count: 3 }, ORIGIN);
    expect(dump(doc).counts).toEqual({ a: 3 });
    expect(readPacking(doc)[0]?.count).toBe(3);
    editPackingItem(doc, "a", { count: 1 }, ORIGIN);
    expect(dump(doc).counts).toEqual({});
    for (const wrong of [100, 2.5, "3", 0, -2]) {
      packingCounts.set("a", wrong);
      expect(readPacking(doc)[0]?.count).toBe(1);
    }
    for (const count of [0, PACKING_COUNT_MAX + 1, 1.5]) {
      expect(() => editPackingItem(doc, "a", { count }, ORIGIN)).toThrow(
        RangeError,
      );
    }
  });

  it("글, 묶음, 개수를 한 번에 고치면 되돌리기 한 번에 모두 돌아온다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    addTo(doc, "a", "옷", "양말");
    editPackingItem(
      doc,
      "a",
      { text: "긴 양말", group: "양말류", count: 4 },
      undo.origin,
    );
    expect(readPacking(doc)[0]).toMatchObject({
      text: "긴 양말",
      group: "양말류",
      count: 4,
    });
    undo.undo();
    expect(readPacking(doc)[0]).toMatchObject({
      text: "양말",
      group: "옷",
      count: 1,
    });
  });

  it("묶음 안에서 옮기고, 다른 묶음으로도 옮긴다", () => {
    const doc = new Y.Doc();
    for (const id of ["a", "b", "c", "d"]) {
      addTo(doc, id, "옷");
    }
    expect(move(doc, "d", "옷", null, "a")).toBe(true);
    expect(layout(doc)).toEqual(["옷:d", "옷:a", "옷:b", "옷:c"]);
    move(doc, "a", "옷", "c", null);
    expect(layout(doc)).toEqual(["옷:d", "옷:b", "옷:c", "옷:a"]);
    move(doc, "b", "서류", null, null);
    expect(layout(doc)).toEqual(["서류:b", "옷:d", "옷:c", "옷:a"]);
    move(doc, "b", null, null, null);
    expect(layout(doc)).toEqual(["옷:d", "옷:c", "옷:a", "-:b"]);
    expect(move(doc, "x", "옷", null, null)).toBe(false);
    expect(() =>
      move(doc, "a", "가".repeat(PACKING_GROUP_MAX + 1), null, null),
    ).toThrow(RangeError);
  });

  it("자리가 그대로면 쓰지 않고, 이웃이 사라졌으면 남은 이웃을 따른다", () => {
    const doc = new Y.Doc();
    for (const id of ["a", "b", "c"]) {
      addTo(doc, id, "옷");
    }
    const update = vi.fn();
    doc.on("update", update);
    expect(move(doc, "b", "옷", "a", "c")).toBe(true);
    expect(move(doc, "a", "옷", null, "b")).toBe(true);
    expect(update).not.toHaveBeenCalled();
    move(doc, "c", "옷", "gone", "a");
    expect(layout(doc)).toEqual(["옷:c", "옷:a", "옷:b"]);
    move(doc, "c", "옷", "gone", null);
    expect(layout(doc)).toEqual(["옷:a", "옷:b", "옷:c"]);
  });

  it("키가 같은 이웃 사이로 옮기면 뒤쪽의 키를 같은 트랜잭션에서 다시 짓는다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    for (const id of ["x", "y", "z"]) {
      addTo(doc, id, "옷");
    }
    tripMaps(doc).packingPositions.set("y", {
      group: "옷",
      order: orderOf(doc, "x"),
    });
    expect(layout(doc)).toEqual(["옷:x", "옷:y", "옷:z"]);
    move(doc, "z", "옷", "x", "y", undo.origin);
    expect(layout(doc)).toEqual(["옷:x", "옷:z", "옷:y"]);
    expect(orderOf(doc, "x") < orderOf(doc, "z")).toBe(true);
    expect(orderOf(doc, "z") < orderOf(doc, "y")).toBe(true);
    undo.undo();
    expect(layout(doc)).toEqual(["옷:x", "옷:y", "옷:z"]);
  });

  it("묶음 이름은 NFC로 맞춰 쓰고 읽는다", () => {
    const doc = new Y.Doc();
    const nfd = "서류".normalize("NFD");
    addTo(doc, "a", "서류");
    addTo(doc, "b", nfd);
    tripMaps(doc).packingPositions.set("c", { group: nfd, order: "a5" });
    tripMaps(doc).packingItems.set("c", { text: "c", order: "a5" });
    expect(layout(doc)).toEqual(["서류:a", "서류:b", "서류:c"]);
    expect(readPacking(doc).every((item) => item.group === "서류")).toBe(true);
  });

  it("내가 옮긴 뒤 남이 다시 옮기면, 내 되돌리기는 남의 자리를 덮지 않는다", () => {
    const { a, b, undo } = twoDocs((doc) => {
      for (const id of ["p", "q", "r"]) {
        addTo(doc, id, "옷");
      }
    }, true);
    move(a, "r", "옷", null, "p", undo.origin);
    sync(a, b);
    move(b, "r", "서류", null, null);
    sync(a, b);
    expect(undo.undo()).toBe(false);
    sync(a, b);
    expectSame(a, b);
    expect(layout(a)).toEqual(["서류:r", "옷:p", "옷:q"]);
  });

  it("순서 키가 틀린 준비물 사이로 옮기면 그 키도 새로 짓는다", () => {
    const doc = new Y.Doc();
    const { packingItems } = tripMaps(doc);
    packingItems.set("bad1", { text: "틀린 1", order: "!" });
    packingItems.set("bad2", { text: "틀린 2" });
    addTo(doc, "ok", null);
    expect(layout(doc)).toEqual(["-:ok", "-:bad1", "-:bad2"]);
    move(doc, "ok", null, "bad1", "bad2");
    expect(layout(doc)).toEqual(["-:bad1", "-:ok", "-:bad2"]);
    expect(Object.keys(dump(doc).positions).sort()).toEqual([
      "bad1",
      "bad2",
      "ok",
    ]);
  });
});

describe.each([true, false])(
  "묶음과 순서를 동시에 고칠 때 (a가 이김: %s)",
  (aWins) => {
    it("옮기기, 글 고치기, 개수 바꾸기는 모두 남는다", () => {
      const { a, b } = twoDocs((doc) => {
        addTo(doc, "a", "옷");
        addTo(doc, "b", "옷");
      }, aWins);
      move(a, "b", "옷", null, "a");
      renamePackingItem(b, "b", "양말", ORIGIN);
      editPackingItem(b, "b", { count: 3 }, ORIGIN);
      sync(a, b);
      expectSame(a, b);
      expect(readPacking(a)).toMatchObject([
        { id: "b", text: "양말", group: "옷", count: 3 },
        { id: "a", group: "옷" },
      ]);
    });

    it("둘이 같은 이름의 묶음에 넣으면 한 묶음이 되고, 키가 같아도 다음 옮기기가 풀어 준다", () => {
      const { a, b } = twoDocs(() => undefined, aWins);
      addTo(a, "x", "옷");
      addTo(b, "y", "옷");
      sync(a, b);
      expectSame(a, b);
      expect(layout(a)).toEqual(["옷:x", "옷:y"]);
      expect(orderOf(a, "x")).toBe(orderOf(a, "y"));
      addTo(a, "z", "옷");
      move(a, "z", "옷", "x", "y");
      sync(a, b);
      expectSame(a, b);
      expect(layout(b)).toEqual(["옷:x", "옷:z", "옷:y"]);
    });

    it("둘이 여러 개를 동시에 넣으면 모두 남고 두 문서가 같다", () => {
      const { a, b } = twoDocs(() => undefined, aWins);
      const inputs = (texts: string[]) =>
        texts.map((text) => ({ text, each: false, group: "옷" }));
      addPackingItems(a, inputs(["양말", "잠옷"]), { origin: ORIGIN });
      addPackingItems(b, inputs(["모자", "장갑"]), { origin: ORIGIN });
      sync(a, b);
      expectSame(a, b);
      const texts = readPacking(a).map((item) => item.text);
      expect([...texts].sort()).toEqual(["모자", "양말", "잠옷", "장갑"]);
      // 두 사람의 줄은 섞일 수 있어도 저마다 넣은 앞뒤는 지킨다.
      expect(texts.indexOf("양말")).toBeLessThan(texts.indexOf("잠옷"));
      expect(texts.indexOf("모자")).toBeLessThan(texts.indexOf("장갑"));
    });

    it("키가 같은 이웃 사이로 옮기는 동안 남이 그 이웃의 묶음을 바꾸면 한쪽만 남는다", () => {
      const { a, b } = twoDocs((doc) => {
        for (const id of ["p", "q", "r"]) {
          addTo(doc, id, "옷");
        }
        tripMaps(doc).packingPositions.set("q", {
          group: "옷",
          order: orderOf(doc, "p"),
        });
      }, aWins);
      // r을 p와 q 사이로 옮기면 q의 키도 다시 짓는다.
      move(a, "r", "옷", "p", "q");
      editPackingItem(b, "q", { group: "서류" }, ORIGIN);
      sync(a, b);
      expectSame(a, b);
      expect(layout(a)).toEqual(
        aWins ? ["옷:p", "옷:r", "옷:q"] : ["서류:q", "옷:p", "옷:r"],
      );
    });

    it("둘이 같은 준비물을 동시에 옮기면 한 자리만 남는다", () => {
      const { a, b } = twoDocs((doc) => {
        for (const id of ["p", "q", "r"]) {
          addTo(doc, id, "옷");
        }
      }, aWins);
      move(a, "r", "옷", null, "p");
      move(b, "r", "서류", null, null);
      sync(a, b);
      expectSame(a, b);
      expect(layout(a)).toEqual(
        aWins ? ["옷:r", "옷:p", "옷:q"] : ["서류:r", "옷:p", "옷:q"],
      );
    });

    it("지우는 동안 남이 옮기고 개수를 바꿔도 지워지고, 되돌리면 남이 바꾼 값으로 돌아온다", () => {
      const { a, b, undo } = twoDocs((doc) => {
        addTo(doc, "i", "옷");
        addTo(doc, "j", "옷");
      }, aWins);
      deletePackingItem(a, "i", undo.origin);
      move(b, "i", "서류", null, null);
      editPackingItem(b, "i", { count: 2 }, ORIGIN);
      sync(a, b);
      expectSame(a, b);
      expect(layout(a)).toEqual(["옷:j"]);
      expect(undo.undo()).toBe(true);
      sync(a, b);
      expectSame(a, b);
      expect(readPacking(a)).toMatchObject([
        { id: "i", group: "서류", count: 2 },
        { id: "j", group: "옷" },
      ]);
    });

    it("지우는 동안 남이 글을 고치면 묶음과 개수도 빠지고, 되돌리면 돌아온다", () => {
      const { a, b, undo } = twoDocs((doc) => {
        addPackingItem(
          doc,
          { text: "양말", each: false, group: "옷", count: 2 },
          { origin: ORIGIN, newId: () => "i" },
        );
      }, aWins);
      deletePackingItem(a, "i", undo.origin);
      renamePackingItem(b, "i", "긴 양말", ORIGIN);
      sync(a, b);
      expectSame(a, b);
      expect(readPacking(a)).toMatchObject([
        { text: "긴 양말", group: null, count: 1 },
      ]);
      expect(undo.undo()).toBe(true);
      sync(a, b);
      expectSame(a, b);
      expect(readPacking(a)).toMatchObject([
        { text: "긴 양말", group: "옷", count: 2 },
      ]);
    });
  },
);
