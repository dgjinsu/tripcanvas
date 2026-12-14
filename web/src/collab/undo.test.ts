import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createDroppedPin,
  deletePin,
  movePin,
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
  const { pins, stops, votes, lodging } = tripMaps(doc);
  return {
    pins: pins.toJSON(),
    stops: stops.toJSON(),
    votes: votes.toJSON(),
    lodging: lodging.toJSON(),
  };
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

  it("효과가 없어진 단계는 건너뛰고 그 앞 단계를 되돌린다", () => {
    // Yjs UndoManager의 동작이다. 화면은 되돌리기 한 번에 핀이 사라질 수 있다는 것을 알아 둔다.
    const a = device();
    const b = device();
    createDroppedPin(a.doc, { position: SEOUL }, ctx(a.undo));
    movePin(a.doc, "p1", BUSAN, a.undo.origin);
    sync(a.doc, b.doc);
    movePin(b.doc, "p1", JEJU, b.undo.origin);
    sync(a.doc, b.doc);

    expect(a.undo.undo()).toBe(true);
    expect(readPin(a.doc, "p1")).toBeNull();
    expect(a.undo.canUndo()).toBe(false);
  });

  it("지우기를 되돌리면 핀과 그 표, 동선 항목, 숙소 확정이 한 번에 돌아온다", () => {
    const { a, b } = pinFromOther();
    // 다른 사람이 투표하고 동선과 숙소에 넣었다. 투표·동선·숙소 함수는 M4~M6에서 만든다.
    b.doc.transact(() => {
      const { stops, votes, lodging } = tripMaps(b.doc);
      votes.set("p1:u2", 1);
      votes.set("p1:u3", 2);
      stops.set("s1", { pinId: "p1", day: 1, order: "a0" });
      lodging.set("1", { pinId: "p1", by: "u2", at: 3 });
    }, b.undo.origin);
    sync(a.doc, b.doc);
    const before = snapshot(a.doc);

    deletePin(a.doc, "p1", a.undo.origin);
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
    deletePin(a.doc, "p1", a.undo.origin);
    a.undo.undo();
    expect(a.undo.redo()).toBe(true);
    expect(readPin(a.doc, "p1")).toBeNull();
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

  it("destroy 뒤에는 변경을 담지 않는다", () => {
    const { doc, undo } = device();
    undo.destroy();
    createDroppedPin(doc, { position: SEOUL }, ctx(undo));
    expect(undo.canUndo()).toBe(false);
  });
});
