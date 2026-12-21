import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createDroppedPin,
  deletePin,
  movePin,
  observePins,
  readPin,
  readPins,
  renamePin,
  setPinMemo,
} from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo, type TripUndo } from "./undo";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const BUSAN = { lat: 35.1796, lng: 129.0756 };
const JEJU = { lat: 33.4996, lng: 126.5312 };

/** 실시간 서버에서 온 변경처럼 이 기기의 출처가 아닌 값으로 합친다. */
const REMOTE = Symbol("remote");

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), REMOTE);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), REMOTE);
}

function snapshot(doc: Y.Doc) {
  return Object.fromEntries(
    Object.entries({ ...tripMaps(doc) }).map(([name, map]) => [
      name,
      map.toJSON(),
    ]),
  );
}

const undos: TripUndo[] = [];
afterEach(() => {
  undos.splice(0).forEach((undo) => undo.destroy());
});

/** 기기 하나: 문서와 되돌리기. 다른 기기가 만든 p1을 받은 상태로 시작할 수 있다. */
function device(): { doc: Y.Doc; undo: TripUndo } {
  const doc = new Y.Doc();
  const undo = createTripUndo(doc);
  undos.push(undo);
  return { doc, undo };
}

function ctx(undo: TripUndo, participantId = "u1") {
  return {
    participantId,
    origin: undo.origin,
    now: () => 1000,
    newId: () => "p1",
  };
}

/** 다른 기기(b)가 p1을 만들고 a가 받는다. a의 되돌리기에는 아무것도 없다. */
function pinFromOther() {
  const a = device();
  const b = device();
  createDroppedPin(b.doc, { position: SEOUL, name: "처음" }, ctx(b.undo, "u2"));
  sync(a.doc, b.doc);
  return { a, b };
}

describe("되돌리기", () => {
  it("만들기를 되돌리면 핀이 없어지고, 다시 하면 돌아온다", () => {
    const { doc, undo } = device();
    createDroppedPin(doc, { position: SEOUL, name: "시청" }, ctx(undo));
    const before = snapshot(doc);

    expect(undo.canUndo()).toBe(true);
    expect(undo.undo()).toBe(true);
    expect(readPins(doc)).toEqual([]);
    expect(undo.canRedo()).toBe(true);

    expect(undo.redo()).toBe(true);
    expect(snapshot(doc)).toEqual(before);
  });

  it("동작 하나가 한 단계다. 연달아 해도 묶지 않는다", () => {
    const { a } = pinFromOther();
    renamePin(a.doc, "p1", "시청", a.undo.origin);
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    setPinMemo(a.doc, "p1", "메모", a.undo.origin);

    a.undo.undo();
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "시청",
      position: BUSAN,
    });
    expect(readPin(a.doc, "p1")).not.toHaveProperty("memo");

    a.undo.undo();
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "시청",
      position: SEOUL,
    });

    a.undo.undo();
    expect(readPin(a.doc, "p1")).toMatchObject({ name: "처음" });
    expect(a.undo.canUndo()).toBe(false);
  });

  it("내 것만 되돌린다. 다른 기기와 다른 출처의 변경은 되돌리지 않는다", () => {
    const { a, b } = pinFromOther();
    renamePin(a.doc, "p1", "a가 고친 이름", a.undo.origin);
    // 같은 참여자의 다른 기기라도 출처가 다르다.
    setPinMemo(b.doc, "p1", "b가 쓴 메모", b.undo.origin);
    sync(a.doc, b.doc);
    // 이 기기의 출처가 아닌 쓰기(예: 다른 코드)는 들어가지 않는다.
    movePin(a.doc, "p1", JEJU, "other-origin");

    expect(a.undo.undo()).toBe(true);
    expect(a.undo.canUndo()).toBe(false);
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "처음",
      memo: "b가 쓴 메모",
      position: JEJU,
    });

    sync(a.doc, b.doc);
    expect(snapshot(a.doc)).toEqual(snapshot(b.doc));
  });

  it("남이 나중에 옮긴 위치를 덮지 않는다", () => {
    const { a, b } = pinFromOther();
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    sync(a.doc, b.doc);
    movePin(b.doc, "p1", JEJU, b.undo.origin);
    sync(a.doc, b.doc);

    expect(a.undo.undo()).toBe(false);
    expect(readPin(a.doc, "p1")).toMatchObject({ position: JEJU });
    sync(a.doc, b.doc);
    expect(snapshot(a.doc)).toEqual(snapshot(b.doc));
  });

  it("남이 그 뒤에 다른 필드를 고쳤으면 내 필드만 되돌린다", () => {
    const { a, b } = pinFromOther();
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    sync(a.doc, b.doc);
    renamePin(b.doc, "p1", "b가 고침", b.undo.origin);
    sync(a.doc, b.doc);

    expect(a.undo.undo()).toBe(true);
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "b가 고침",
      position: SEOUL,
    });
  });

  it("효과가 없어진 단계는 그것만 버린다. 앞 단계는 다음에 누를 때 되돌린다", () => {
    // Yjs만 쓰면 한 번에 p1 이동을 버리고 p2 만들기까지 되돌려서, 화면 밖의 p2가 사라진다.
    const { a, b } = pinFromOther();
    createDroppedPin(
      a.doc,
      { position: BUSAN },
      { ...ctx(a.undo), newId: () => "p2" },
    );
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    sync(a.doc, b.doc);
    b.doc.transact(() => tripMaps(b.doc).votes.set("p2:u2", 1), b.undo.origin);
    movePin(b.doc, "p1", JEJU, b.undo.origin);
    sync(a.doc, b.doc);

    expect(a.undo.undo()).toBe(false);
    expect(readPin(a.doc, "p1")).toMatchObject({ position: JEJU });
    expect(readPin(a.doc, "p2")).not.toBeNull();
    expect(a.undo.canUndo()).toBe(true);
    expect(a.undo.canRedo()).toBe(false);

    expect(a.undo.undo()).toBe(true);
    expect(readPin(a.doc, "p2")).toBeNull();
    expect(a.undo.canUndo()).toBe(false);
  });

  it("다시 하기도 효과가 없어졌으면 그 단계만 버리고 남의 값을 덮지 않는다", () => {
    const { a, b } = pinFromOther();
    renamePin(a.doc, "p1", "하나", a.undo.origin);
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    a.undo.undo();
    a.undo.undo();
    sync(a.doc, b.doc);
    renamePin(b.doc, "p1", "b가 고침", b.undo.origin);
    sync(a.doc, b.doc);

    expect(a.undo.redo()).toBe(false);
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "b가 고침",
      position: SEOUL,
    });
    expect(a.undo.redo()).toBe(true);
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "b가 고침",
      position: BUSAN,
    });
  });

  it("지우기를 되돌리면 핀과 그 표, 동선 항목, 숙소 확정이 한 번에 돌아온다", () => {
    const { a, b } = pinFromOther();
    // 다른 사람이 투표하고 동선과 숙소에 넣었다.
    b.doc.transact(() => {
      const { stops, votes, lodging } = tripMaps(b.doc);
      votes.set("p1:u2", 1);
      votes.set("p1:u3", 2);
      stops.set("p1", { day: 1, order: "a0" });
      lodging.set("1", { pinId: "p1", by: "u2", at: 3 });
    }, b.undo.origin);
    sync(a.doc, b.doc);
    const before = snapshot(a.doc);

    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    expect(readPin(a.doc, "p1")).toBeNull();
    expect(tripMaps(a.doc).votes.size).toBe(0);

    expect(a.undo.undo()).toBe(true);
    expect(snapshot(a.doc)).toEqual(before);
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "처음",
      position: SEOUL,
    });
    expect(a.undo.canUndo()).toBe(false);

    // 되돌린 결과도 다른 사람에게 그대로 간다.
    sync(a.doc, b.doc);
    expect(snapshot(b.doc)).toEqual(before);
  });

  it("되돌린 지우기를 다시 하면 또 지운다", () => {
    const { a } = pinFromOther();
    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    a.undo.undo();
    expect(a.undo.redo()).toBe(true);
    expect(readPin(a.doc, "p1")).toBeNull();
  });

  it("같은 필드를 연달아 고친 것도 한 단계씩 되돌리고 다시 한다. 그사이 남이 고친 다른 필드는 남는다", () => {
    const { a, b } = pinFromOther();
    renamePin(a.doc, "p1", "하나", a.undo.origin);
    renamePin(a.doc, "p1", "둘", a.undo.origin);
    sync(a.doc, b.doc);
    setPinMemo(b.doc, "p1", "b의 메모", b.undo.origin);
    sync(a.doc, b.doc);

    a.undo.undo();
    expect(readPin(a.doc, "p1")).toMatchObject({ name: "하나" });
    a.undo.undo();
    expect(readPin(a.doc, "p1")).toMatchObject({ name: "처음" });
    a.undo.redo();
    expect(readPin(a.doc, "p1")).toMatchObject({ name: "하나" });
    a.undo.redo();
    expect(readPin(a.doc, "p1")).toMatchObject({
      name: "둘",
      memo: "b의 메모",
    });
    expect(a.undo.canRedo()).toBe(false);
  });

  it("되돌리는 도중에 불린 문서 구독에서도 남은 단계가 있으면 canUndo가 true다", () => {
    // canRedo는 트랜잭션이 끝난 뒤에 바뀐다(Yjs가 구독 다음에 다시 하기 단계를 쌓는다). 그 변화는 onChange로 알린다.
    const { doc, undo } = device();
    createDroppedPin(doc, { position: SEOUL }, ctx(undo));
    movePin(doc, "p1", BUSAN, undo.origin);
    const seen: boolean[] = [];
    const stop = observePins(doc, () => seen.push(undo.canUndo()));

    undo.undo();
    stop();
    expect(seen).toEqual([true]);
  });

  it("새로 고치면 다시 하기 목록이 비워진다", () => {
    const { a } = pinFromOther();
    renamePin(a.doc, "p1", "하나", a.undo.origin);
    a.undo.undo();
    expect(a.undo.canRedo()).toBe(true);
    renamePin(a.doc, "p1", "둘", a.undo.origin);
    expect(a.undo.canRedo()).toBe(false);
    expect(a.undo.redo()).toBe(false);
  });

  it("canUndo, canRedo가 바뀔 때만 onChange를 부른다", () => {
    const { a, b } = pinFromOther();
    const listener = vi.fn();
    const stop = a.undo.onChange(listener);

    renamePin(a.doc, "p1", "하나", a.undo.origin);
    expect(listener).toHaveBeenCalledTimes(1);
    renamePin(a.doc, "p1", "둘", a.undo.origin);
    expect(listener).toHaveBeenCalledTimes(1);

    a.undo.undo();
    expect(listener).toHaveBeenCalledTimes(2);
    a.undo.undo();
    expect(listener).toHaveBeenCalledTimes(3);

    // 다른 사람의 변경은 상태를 바꾸지 않는다.
    renamePin(b.doc, "p1", "b", b.undo.origin);
    sync(a.doc, b.doc);
    expect(listener).toHaveBeenCalledTimes(3);

    stop();
    a.undo.redo();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("효과 없는 단계만 버려지고 끝나도 onChange를 부른다", () => {
    const { a, b } = pinFromOther();
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    sync(a.doc, b.doc);
    movePin(b.doc, "p1", JEJU, b.undo.origin);
    sync(a.doc, b.doc);
    const listener = vi.fn();
    a.undo.onChange(listener);

    expect(a.undo.undo()).toBe(false);
    expect(a.undo.canUndo()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("만들기를 되돌리면 남이 그 핀에 단 표는 고아로 남고, 다시 하면 다시 살아난다", () => {
    const a = device();
    const b = device();
    createDroppedPin(a.doc, { position: SEOUL }, ctx(a.undo));
    sync(a.doc, b.doc);
    b.doc.transact(() => tripMaps(b.doc).votes.set("p1:u2", 1), b.undo.origin);
    sync(a.doc, b.doc);

    a.undo.undo();
    expect(readPin(a.doc, "p1")).toBeNull();
    expect(tripMaps(a.doc).votes.toJSON()).toEqual({ "p1:u2": 1 });

    a.undo.redo();
    expect(readPin(a.doc, "p1")).not.toBeNull();
    expect(tripMaps(a.doc).votes.toJSON()).toEqual({ "p1:u2": 1 });
  });

  describe("알려진 한계 (Yjs 되돌리기의 동작)", () => {
    it("지우는 동안 남이 옮긴 직접 핀은 지우기를 되돌리면 옮기기 전 자리로 돌아온다", () => {
      // 남의 값은 지워진 핀 안에 들어가 함께 지워졌다. 그 값은 되살리지 못한다(결정 0069).
      const { a, b } = pinFromOther();
      deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
      movePin(b.doc, "p1", JEJU, b.undo.origin);
      sync(a.doc, b.doc);

      expect(a.undo.undo()).toBe(true);
      expect(readPins(a.doc)).toEqual([
        {
          id: "p1",
          kind: "dropped",
          position: SEOUL,
          name: "처음",
          category: "other",
          createdBy: "u2",
          createdAt: 1000,
        },
      ]);
      sync(a.doc, b.doc);
      expect(snapshot(a.doc)).toEqual(snapshot(b.doc));

      expect(
        deletePin(b.doc, "p1", { participantId: "u1", origin: b.undo.origin }),
      ).toBe(true);
      sync(a.doc, b.doc);
      expect(readPins(a.doc)).toEqual([]);
      expect(snapshot(a.doc)).toEqual(snapshot(b.doc));
    });

    it("위치 없는 핀에 위치를 주고 되돌리면 다시 위치가 없다", () => {
      const { a, b } = pinFromOther();
      // 예전 문서에는 위치가 빈 핀이 남아 있을 수 있다.
      a.doc.transact(
        () =>
          (tripMaps(a.doc).pins.get("p1") as Y.Map<unknown>).delete("position"),
        REMOTE,
      );
      sync(a.doc, b.doc);
      expect(readPin(b.doc, "p1")).toMatchObject({ position: null });

      expect(movePin(b.doc, "p1", BUSAN, b.undo.origin)).toBe(true);
      sync(a.doc, b.doc);
      expect(readPin(a.doc, "p1")).toMatchObject({ position: BUSAN });

      expect(b.undo.undo()).toBe(true);
      sync(a.doc, b.doc);
      expect(readPin(a.doc, "p1")).toMatchObject({ position: null });
      expect(snapshot(a.doc)).toEqual(snapshot(b.doc));
    });

    it("지우는 동안 남이 고친 이름은 지우기를 되돌리면 옛 이름으로 돌아온다", () => {
      const { a, b } = pinFromOther();
      deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
      renamePin(b.doc, "p1", "b가 고침", b.undo.origin);
      sync(a.doc, b.doc);

      a.undo.undo();
      expect(readPin(a.doc, "p1")).toMatchObject({
        position: SEOUL,
        name: "처음",
      });
    });

    it("지우는 동안 남이 취소한 표는 지우기를 되돌리면 다시 생긴다", () => {
      // 같은 항목을 둘이 동시에 지우면 Yjs는 누가 지웠는지 가르지 않는다.
      const { a, b } = pinFromOther();
      b.doc.transact(
        () => tripMaps(b.doc).votes.set("p1:u2", 1),
        b.undo.origin,
      );
      sync(a.doc, b.doc);
      deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
      b.doc.transact(
        () => tripMaps(b.doc).votes.delete("p1:u2"),
        b.undo.origin,
      );
      sync(a.doc, b.doc);

      a.undo.undo();
      expect(tripMaps(a.doc).votes.toJSON()).toEqual({ "p1:u2": 1 });
    });
  });

  it("destroy 뒤에는 변경을 담지 않는다", () => {
    const { doc, undo } = device();
    undo.destroy();
    createDroppedPin(doc, { position: SEOUL }, ctx(undo));
    expect(undo.canUndo()).toBe(false);
  });
});
