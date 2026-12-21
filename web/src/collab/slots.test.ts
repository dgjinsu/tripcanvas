import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  movePin,
  PIN_TEXT_MAX,
  renamePin,
  setPinCategory,
  setPinMemo,
  type Pin,
} from "./pins";
import {
  confirmPin,
  moveStop,
  readRoute,
  setPinDay,
  unconfirmPin,
} from "./route";
import { setPinArriveAt, setPinStay } from "./schedule";
import {
  chooseForSlot,
  clearSlotChoice,
  createSlot,
  observeTripPins,
  readTripPins,
  setSlotPick,
} from "./slots";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import { vote } from "./votes";

const ORIGIN = Symbol("test");
const WHO = { participantId: "minji", origin: ORIGIN, now: () => 100 };

function sync(...docs: Y.Doc[]): void {
  for (const from of docs) {
    for (const to of docs) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
}

const addSlot = (doc: Y.Doc, id: string, day = 1, title = "점심 밥집") =>
  createSlot(
    doc,
    { title, day, category: "food" },
    { ...WHO, newId: () => id },
  );

const addPlace = (doc: Y.Doc, id: string, lat = 33) =>
  createDroppedPin(
    doc,
    { position: { lat, lng: 126 }, name: id, category: "food" },
    { ...WHO, newId: () => id },
  );

const pick = (doc: Y.Doc, slot: string, pin: string, on = true, at = 1) =>
  setSlotPick(doc, slot, pin, on, ORIGIN, () => at);

const choose = (doc: Y.Doc, slot: string, pin: string, origin = ORIGIN) =>
  chooseForSlot(doc, slot, pin, { ...WHO, origin });

const pinOf = (doc: Y.Doc, id: string): Pin =>
  readTripPins(doc).find((pin) => pin.id === id)!;

const chosen = (doc: Y.Doc, id: string) =>
  pinOf(doc, id).slot?.choice?.pinId ?? null;

const days = (doc: Y.Doc) => Object.fromEntries(readRoute(doc, 3).days);

/** 자리 하나와 밥집 둘. 두 문서가 같은 내용에서 시작한다 */
function twoDocs(aWins: boolean): { a: Y.Doc; b: Y.Doc } {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  addSlot(a, "slot");
  addPlace(a, "p1");
  addPlace(a, "p2", 34);
  pick(a, "slot", "p1", true, 1);
  pick(a, "slot", "p2", true, 2);
  sync(a, b);
  return { a, b };
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(readTripPins(a)).toEqual(readTripPins(b));
  expect(readRoute(a, 3)).toEqual(readRoute(b, 3));
}

describe("자리 만들기", () => {
  it("그 Day 맨 뒤에 들어가고, 위치 없는 확정 핀으로 읽는다", () => {
    const doc = new Y.Doc();
    addPlace(doc, "p1");
    confirmPin(doc, "p1", 1, WHO);
    addSlot(doc, "slot", 1, " 점심 밥집 ");
    expect(days(doc)).toEqual({ 1: ["p1", "slot"] });
    expect(pinOf(doc, "slot")).toEqual({
      id: "slot",
      kind: "dropped",
      position: null,
      name: "점심 밥집",
      category: "food",
      createdBy: "minji",
      createdAt: 100,
      confirmed: { by: "minji", at: 100 },
      slot: { title: "점심 밥집", choice: null, picks: [] },
    });
  });

  it("틀린 값은 던지고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    expect(() => addSlot(doc, "s", 1, " ")).toThrow(RangeError);
    expect(() => addSlot(doc, "s", 1, "가".repeat(PIN_TEXT_MAX + 1))).toThrow(
      RangeError,
    );
    expect(() => addSlot(doc, "s", 0)).toThrow(RangeError);
    expect(readTripPins(doc)).toEqual([]);
    addSlot(doc, "s");
    expect(() => addSlot(doc, "s")).toThrow("이미 있는");
  });

  it("순서, 시각, 메모, 제목을 보통 장소처럼 고친다", () => {
    const doc = new Y.Doc();
    addSlot(doc, "slot");
    addPlace(doc, "p1");
    confirmPin(doc, "p1", 1, WHO);
    moveStop(doc, "slot", 1, "p1", null, ORIGIN);
    setPinArriveAt(doc, "slot", 720, ORIGIN);
    setPinStay(doc, "slot", 60, ORIGIN);
    setPinMemo(doc, "slot", "4명 예약", ORIGIN);
    renamePin(doc, "slot", "늦은 점심", ORIGIN);
    expect(days(doc)).toEqual({ 1: ["p1", "slot"] });
    expect(pinOf(doc, "slot")).toMatchObject({
      name: "늦은 점심",
      arriveAt: 720,
      stayMinutes: 60,
      memo: "4명 예약",
      slot: { title: "늦은 점심" },
    });
    setPinDay(doc, "slot", null, ORIGIN);
    expect(readRoute(doc, 3).unscheduled).toEqual(["slot"]);
  });

  it("자리에는 투표, 확정, 되돌리기, 옮기기, 숙소를 쓰지 않는다", () => {
    const doc = new Y.Doc();
    addSlot(doc, "slot");
    const before = JSON.stringify(doc.toJSON());
    expect(vote(doc, "slot", "minji", ORIGIN)).toBe(false);
    expect(confirmPin(doc, "slot", 2, WHO)).toBe(false);
    expect(unconfirmPin(doc, "slot", ORIGIN)).toBe(false);
    expect(movePin(doc, "slot", { lat: 1, lng: 1 }, ORIGIN)).toBe(false);
    expect(setPinCategory(doc, "slot", "lodging", ORIGIN)).toBe(false);
    expect(JSON.stringify(doc.toJSON())).toBe(before);
  });
});

describe("후보와 정하기", () => {
  it("넣은 순서대로 읽고, 숙소와 자리와 없는 핀은 후보가 되지 않는다", () => {
    const doc = new Y.Doc();
    addSlot(doc, "slot");
    addSlot(doc, "other");
    addPlace(doc, "p1");
    addPlace(doc, "p2");
    addPlace(doc, "stay");
    setPinCategory(doc, "stay", "lodging", ORIGIN);
    expect(pick(doc, "slot", "p2", true, 1)).toBe(true);
    expect(pick(doc, "slot", "p1", true, 2)).toBe(true);
    expect(pick(doc, "other", "p1")).toBe(true);
    expect(pick(doc, "slot", "stay")).toBe(false);
    expect(pick(doc, "slot", "other")).toBe(false);
    expect(pick(doc, "slot", "gone")).toBe(false);
    expect(pick(doc, "p1", "p2")).toBe(false);
    expect(choose(doc, "slot", "stay")).toBe(false);
    expect(choose(doc, "p1", "p2")).toBe(false);
    expect(pinOf(doc, "slot").slot?.picks).toEqual(["p2", "p1"]);
    expect(pinOf(doc, "other").slot?.picks).toEqual(["p1"]);
    pick(doc, "slot", "p2", false);
    expect(pinOf(doc, "slot").slot?.picks).toEqual(["p1"]);
  });

  it("이미 그 상태면 쓰지 않는다", () => {
    const { a } = twoDocs(true);
    const update = vi.fn();
    a.on("update", update);
    expect(pick(a, "slot", "p1")).toBe(true);
    expect(clearSlotChoice(a, "slot", "p1", ORIGIN)).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it("정한 자리는 장소의 이름과 위치로, 시각과 메모는 자리의 것으로 보인다", () => {
    const doc = new Y.Doc();
    addSlot(doc, "slot");
    createKakaoPin(
      doc,
      { placeId: "77", query: "돔베고기", category: "food" },
      { ...WHO, newId: () => "k" },
    );
    setPinMemo(doc, "k", "웨이팅 김", ORIGIN);
    setPinStay(doc, "k", 30, ORIGIN);
    setPinArriveAt(doc, "slot", 720, ORIGIN);
    pick(doc, "slot", "k");
    expect(choose(doc, "slot", "k")).toBe(true);
    const slot = pinOf(doc, "slot");
    expect(slot).toMatchObject({
      id: "slot",
      kind: "kakao",
      kakao: { placeId: "77", query: "돔베고기" },
      arriveAt: 720,
      confirmed: { by: "minji", at: 100 },
      slot: {
        title: "점심 밥집",
        choice: { pinId: "k", by: "minji", at: 100 },
        picks: ["k"],
      },
    });
    expect(slot.name).toBeUndefined();
    expect(slot.memo).toBeUndefined();
    expect(slot.stayMinutes).toBeUndefined();
    expect(pinOf(doc, "k").takenBy).toBe("slot");
    expect(days(doc)).toEqual({ 1: ["slot"] });

    expect(clearSlotChoice(doc, "slot", "k", ORIGIN)).toBe(true);
    expect(pinOf(doc, "slot")).toMatchObject({
      name: "점심 밥집",
      position: null,
    });
    expect(pinOf(doc, "k").takenBy).toBeUndefined();
  });

  it("정한 장소를 지우거나 숙소로 바꾸면 다시 정할 자리가 된다", () => {
    const { a } = twoDocs(true);
    choose(a, "slot", "p1");
    setPinCategory(a, "p1", "lodging", ORIGIN);
    expect(chosen(a, "slot")).toBeNull();
    setPinCategory(a, "p1", "food", ORIGIN);
    expect(chosen(a, "slot")).toBe("p1");
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    expect(chosen(a, "slot")).toBeNull();
    expect(pinOf(a, "slot").slot?.picks).toEqual(["p2"]);
    expect([...tripMaps(a).slotPicks.keys()]).toEqual(["slot:p2"]);
  });

  it("자리를 지우면 후보 묶음만 사라지고 장소와 표는 남는다", () => {
    const { a } = twoDocs(true);
    vote(a, "p1", "minji", ORIGIN);
    choose(a, "slot", "p1");
    deletePin(a, "slot", { participantId: "u1", origin: ORIGIN });
    expect(readTripPins(a).map((p) => [p.id, p.takenBy])).toEqual([
      ["p1", undefined],
      ["p2", undefined],
    ]);
    expect(tripMaps(a).slotPicks.size).toBe(0);
    expect(tripMaps(a).votes.size).toBe(1);
    expect(tripMaps(a).stops.size).toBe(0);
  });

  it("모양이 틀린 값은 없는 것으로 읽는다", () => {
    const { a } = twoDocs(true);
    const { pins, slotPicks } = tripMaps(a);
    slotPicks.set("slot", 1);
    slotPicks.set("slot:p1:x", 1);
    slotPicks.set(":p1", 1);
    slotPicks.set("slot:p1", "언제");
    const map = pins.get("slot") as Y.Map<unknown>;
    map.set("choice", "p1");
    expect(pinOf(a, "slot").slot).toEqual({
      title: "점심 밥집",
      choice: null,
      picks: ["p1", "p2"],
    });
    map.set("choice", { pinId: "p1", by: 3 });
    expect(pinOf(a, "slot").slot?.choice).toEqual({
      pinId: "p1",
      by: null,
      at: null,
    });
    map.set("category", "lodging");
    expect(readRoute(a, 3).days.get(1)).toEqual(["slot"]);
  });

  it("핀과 후보가 바뀌면 알린다", () => {
    const { a, b } = twoDocs(true);
    const listener = vi.fn();
    const stop = observeTripPins(a, listener);
    pick(b, "slot", "p1", false);
    sync(a, b);
    expect(listener).toHaveBeenCalledTimes(1);
    choose(b, "slot", "p2");
    sync(a, b);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    pick(a, "slot", "p1");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe.each([true, false])("동시 편집 (a가 이김: %s)", (aWins) => {
  it("서로 다른 후보를 넣으면 둘 다 남는다", () => {
    const { a, b } = twoDocs(aWins);
    pick(a, "slot", "p1", false);
    pick(a, "slot", "p2", false);
    sync(a, b);
    pick(a, "slot", "p1");
    pick(b, "slot", "p2");
    sync(a, b);
    expectSame(a, b);
    expect(pinOf(a, "slot").slot?.picks).toHaveLength(2);
  });

  it("서로 다른 장소로 정하면 한 결과로 모인다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    choose(b, "slot", "p2");
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe(aWins ? "p1" : "p2");
    expect(readTripPins(a).filter((p) => p.takenBy)).toHaveLength(1);
  });

  it("한 사람이 장소를 확정하는 동안 남이 자리로 정하면 둘 다 남는다", () => {
    const { a, b } = twoDocs(aWins);
    confirmPin(a, "p1", 2, WHO);
    choose(b, "slot", "p1");
    sync(a, b);
    expectSame(a, b);
    expect(days(a)).toEqual({ 1: ["slot"], 2: ["p1"] });
    expect(pinOf(a, "p1")).toMatchObject({ takenBy: "slot" });
    expect(pinOf(a, "p1").confirmed).toBeDefined();
  });

  it("두 자리를 같은 장소로 동시에 정하면 둘 다 정해진다", () => {
    const { a, b } = twoDocs(aWins);
    addSlot(a, "dinner", 2);
    sync(a, b);
    choose(a, "slot", "p1");
    choose(b, "dinner", "p1");
    sync(a, b);
    expectSame(a, b);
    expect([chosen(a, "slot"), chosen(a, "dinner")]).toEqual(["p1", "p1"]);
  });

  it("정하는 동안 남이 순서와 시각을 바꿔도 모두 남는다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    setPinDay(b, "slot", 2, ORIGIN);
    setPinArriveAt(b, "slot", 1080, ORIGIN);
    sync(a, b);
    expectSame(a, b);
    expect(days(a)).toEqual({ 2: ["slot"] });
    expect(pinOf(a, "slot")).toMatchObject({ name: "p1", arriveAt: 1080 });
  });

  it("정하는 동안 남이 후보에서 빼면 정한 것이 남는다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    pick(b, "slot", "p1", false);
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p1");
    expect(pinOf(a, "slot").slot?.picks).toEqual(["p2", "p1"]);
  });

  it("정하는 동안 남이 그 장소를 지우면 정할 자리로 남는다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    deletePin(b, "p1", { participantId: "u1", origin: ORIGIN });
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBeNull();
    expect(days(a)).toEqual({ 1: ["slot"] });
  });

  it("남이 자리를 지우는 동안 정하거나 후보를 넣어도 자리는 돌아오지 않는다", () => {
    const { a, b } = twoDocs(aWins);
    deletePin(a, "slot", { participantId: "u1", origin: ORIGIN });
    choose(b, "slot", "p1");
    addPlace(b, "p3");
    pick(b, "slot", "p3");
    sync(a, b);
    expectSame(a, b);
    expect(readTripPins(a).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(readTripPins(a).some((p) => p.takenBy)).toBe(false);
  });

  it("그 장소를 지우는 동안 남이 다른 장소로 바꾸면 바꾼 것이 남는다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    sync(a, b);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    choose(b, "slot", "p2");
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p2");
  });

  it("되돌리는 동안 남이 다른 장소로 바꾸면 바꾼 것이 남는다", () => {
    const { a, b } = twoDocs(aWins);
    choose(a, "slot", "p1");
    sync(a, b);
    clearSlotChoice(a, "slot", "p1", ORIGIN);
    choose(b, "slot", "p2");
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p2");
    // 화면이 아직 p1을 보고 누른 되돌리기는 p2를 지우지 않는다.
    expect(clearSlotChoice(a, "slot", "p1", ORIGIN)).toBe(false);
  });
});

describe("되돌리기", () => {
  it("자리 만들기, 후보 넣기, 정하기를 한 번씩 되돌리고 다시 한다", () => {
    const doc = new Y.Doc();
    addPlace(doc, "p1");
    const undo = createTripUndo(doc);
    createSlot(
      doc,
      { title: "저녁", day: 2 },
      { ...WHO, origin: undo.origin, newId: () => "slot" },
    );
    undo.undo();
    expect(readTripPins(doc).map((p) => p.id)).toEqual(["p1"]);
    expect(tripMaps(doc).stops.size).toBe(0);
    undo.redo();
    expect(days(doc)).toEqual({ 2: ["slot"] });
  });

  it("내가 정한 것을 되돌려도 남이 바꾼 결정은 남는다", () => {
    const { a, b } = twoDocs(true);
    const undo = createTripUndo(a);
    choose(a, "slot", "p1", undo.origin);
    sync(a, b);
    choose(b, "slot", "p2");
    sync(a, b);
    undo.undo();
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p2");
  });

  it("남이 정한 뒤 자리 만들기를 되돌리면 자리가 사라지고, 다시 하면 결정까지 돌아온다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    addPlace(a, "p1");
    const undo = createTripUndo(a);
    createSlot(
      a,
      { title: "저녁", day: 1 },
      { ...WHO, origin: undo.origin, newId: () => "slot" },
    );
    sync(a, b);
    pick(b, "slot", "p1");
    vote(b, "p1", "junho", ORIGIN);
    choose(b, "slot", "p1");
    sync(a, b);
    undo.undo();
    sync(a, b);
    expectSame(a, b);
    expect(readTripPins(a).map((p) => [p.id, p.takenBy])).toEqual([
      ["p1", undefined],
    ]);
    expect(tripMaps(a).votes.size).toBe(1);
    undo.redo();
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p1");
  });

  it("정한 장소를 지운 것을 되돌리면 자리도 다시 정해진다", () => {
    const { a, b } = twoDocs(true);
    choose(a, "slot", "p1");
    const undo = createTripUndo(a);
    deletePin(a, "p1", { participantId: "u1", origin: undo.origin });
    sync(a, b);
    undo.undo();
    sync(a, b);
    expectSame(a, b);
    expect(chosen(a, "slot")).toBe("p1");
    expect(pinOf(a, "slot").slot?.picks).toEqual(["p1", "p2"]);
  });
});
