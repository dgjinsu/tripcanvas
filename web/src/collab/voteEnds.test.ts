import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { restorePin } from "./deletedPins";
import { createDroppedPin, deletePin, readPin, type Pin } from "./pins";
import { createSlot, readTripPins, setSlotPick } from "./slots";
import { applyTripCopy, buildTripCopy } from "./tripCopy";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import {
  observeVoteEnds,
  readCandidatesVoteEnd,
  setCandidatesVoteEnd,
  setSlotVoteEnd,
} from "./voteEnds";
import { readVotes, vote } from "./votes";

// 투표 마감(결정 0097). 문서 두 개로 동시 편집을 흉내 낸다(docs/realtime.md의 '테스트').

const ORIGIN = Symbol("test");
const MINJI = { participantId: "minji", origin: ORIGIN, now: () => 100 };
const JUNHO = { participantId: "junho", origin: ORIGIN, now: () => 200 };
const FRI = Date.parse("2027-03-12T12:00:00Z");
const SAT = Date.parse("2027-03-13T12:00:00Z");

function sync(...docs: Y.Doc[]): void {
  for (const from of docs) {
    for (const to of docs) {
      Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)));
    }
  }
}

const slotOf = (doc: Y.Doc, id: string): Pin["slot"] =>
  readTripPins(doc).find((pin) => pin.id === id)?.slot;

/** 자리 하나와 후보 장소 하나. 두 문서가 같은 내용에서 시작한다 */
function twoDocs(aWins: boolean): { a: Y.Doc; b: Y.Doc } {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.clientID = aWins ? 20 : 10;
  b.clientID = aWins ? 10 : 20;
  createSlot(a, { title: "점심", day: 1 }, { ...MINJI, newId: () => "slot" });
  createDroppedPin(
    a,
    { position: { lat: 35, lng: 129 }, name: "국밥", category: "food" },
    { ...MINJI, newId: () => "p1" },
  );
  setSlotPick(a, "slot", "p1", true, ORIGIN, () => 1);
  sync(a, b);
  return { a, b };
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(readTripPins(a)).toEqual(readTripPins(b));
  expect(readCandidatesVoteEnd(a)).toEqual(readCandidatesVoteEnd(b));
  expect(tripMaps(a).voteEnds.toJSON()).toEqual(tripMaps(b).voteEnds.toJSON());
}

describe("후보 목록의 마감", () => {
  it("정하고, 바꾸고, 없앤다. 값은 마감, 정한 사람, 정한 때 한 값이다", () => {
    const doc = new Y.Doc();
    expect(readCandidatesVoteEnd(doc)).toBeNull();
    setCandidatesVoteEnd(doc, FRI, MINJI);
    expect(readCandidatesVoteEnd(doc)).toEqual({
      endsAt: FRI,
      by: "minji",
      at: 100,
    });
    expect(tripMaps(doc).voteEnds.toJSON()).toEqual({
      candidates: { endsAt: FRI, by: "minji", at: 100 },
    });
    setCandidatesVoteEnd(doc, SAT, JUNHO);
    expect(readCandidatesVoteEnd(doc)).toEqual({
      endsAt: SAT,
      by: "junho",
      at: 200,
    });
    setCandidatesVoteEnd(doc, null, MINJI);
    expect(readCandidatesVoteEnd(doc)).toBeNull();
    expect(tripMaps(doc).voteEnds.has("candidates")).toBe(false);
  });

  it("같은 때를 다시 정하거나 없는 마감을 없애면 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    setCandidatesVoteEnd(doc, FRI, MINJI);
    const set = Y.encodeStateAsUpdate(doc);
    setCandidatesVoteEnd(doc, FRI, JUNHO);
    expect(Y.encodeStateAsUpdate(doc)).toEqual(set);
    expect(readCandidatesVoteEnd(doc)?.by).toBe("minji");
    setCandidatesVoteEnd(doc, null, MINJI);
    const cleared = Y.encodeStateAsUpdate(doc);
    setCandidatesVoteEnd(doc, null, MINJI);
    expect(Y.encodeStateAsUpdate(doc)).toEqual(cleared);
  });

  it("틀린 때와 빈 참여자는 RangeError다", () => {
    const doc = new Y.Doc();
    for (const bad of [
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      9e15,
    ]) {
      expect(() => setCandidatesVoteEnd(doc, bad, MINJI)).toThrow(RangeError);
    }
    expect(() =>
      setCandidatesVoteEnd(doc, FRI, { ...MINJI, participantId: "" }),
    ).toThrow(RangeError);
    expect(tripMaps(doc).voteEnds.size).toBe(0);
  });

  it("모양이 틀린 값은 마감이 없는 것으로 읽고 지우지 않는다", () => {
    const doc = new Y.Doc();
    const { voteEnds } = tripMaps(doc);
    for (const bad of [FRI, { endsAt: "내일" }, { endsAt: 0 }, null, [FRI]]) {
      voteEnds.set("candidates", bad);
      expect(readCandidatesVoteEnd(doc)).toBeNull();
    }
    voteEnds.set("candidates", { endsAt: FRI, by: 3, at: "어제" });
    expect(readCandidatesVoteEnd(doc)).toEqual({
      endsAt: FRI,
      by: null,
      at: null,
    });
    expect(voteEnds.has("candidates")).toBe(true);
  });

  it("바뀌면 알린다", () => {
    const doc = new Y.Doc();
    let calls = 0;
    const off = observeVoteEnds(doc, () => (calls += 1));
    setCandidatesVoteEnd(doc, FRI, MINJI);
    setCandidatesVoteEnd(doc, null, MINJI);
    off();
    setCandidatesVoteEnd(doc, SAT, MINJI);
    expect(calls).toBe(2);
  });
});

describe("자리의 마감", () => {
  it("자리 핀의 voteEnds에 쓰고 slot.ends로 읽는다", () => {
    const { a } = twoDocs(true);
    expect(setSlotVoteEnd(a, "slot", FRI, MINJI)).toBe(true);
    expect(slotOf(a, "slot")?.ends).toEqual({
      endsAt: FRI,
      by: "minji",
      at: 100,
    });
    expect(readPin(a, "slot")?.slot?.ends?.endsAt).toBe(FRI);
    expect(setSlotVoteEnd(a, "slot", null, MINJI)).toBe(true);
    expect(slotOf(a, "slot")).not.toHaveProperty("ends");
  });

  it("자리가 아니거나 없는 핀이면 false이고 쓰지 않는다", () => {
    const { a } = twoDocs(true);
    expect(setSlotVoteEnd(a, "p1", FRI, MINJI)).toBe(false);
    expect(setSlotVoteEnd(a, "없음", FRI, MINJI)).toBe(false);
    expect(tripMaps(a).pins.get("p1")).toBeInstanceOf(Y.Map);
    expect((tripMaps(a).pins.get("p1") as Y.Map<unknown>).has("voteEnds")).toBe(
      false,
    );
  });

  it("틀린 값은 마감이 없는 것으로 읽는다", () => {
    const { a } = twoDocs(true);
    const map = tripMaps(a).pins.get("slot") as Y.Map<unknown>;
    map.set("voteEnds", { endsAt: -5, by: "minji", at: 1 });
    expect(slotOf(a, "slot")).not.toHaveProperty("ends");
  });

  it("장소 핀에 쓴 voteEnds는 읽지 않는다", () => {
    const { a } = twoDocs(true);
    const map = tripMaps(a).pins.get("p1") as Y.Map<unknown>;
    map.set("voteEnds", { endsAt: FRI, by: "minji", at: 1 });
    expect(readPin(a, "p1")?.slot).toBeUndefined();
  });
});

describe("동시에 고치기", () => {
  it.each([true, false])(
    "둘이 다른 때로 정하면 한 사람의 값이 통째로 남는다 (a가 이김: %s)",
    (aWins) => {
      const { a, b } = twoDocs(aWins);
      setCandidatesVoteEnd(a, FRI, MINJI);
      setCandidatesVoteEnd(b, SAT, JUNHO);
      setSlotVoteEnd(a, "slot", FRI, MINJI);
      setSlotVoteEnd(b, "slot", SAT, JUNHO);
      sync(a, b);
      const winner = aWins
        ? { endsAt: FRI, by: "minji", at: 100 }
        : { endsAt: SAT, by: "junho", at: 200 };
      expect(readCandidatesVoteEnd(a)).toEqual(winner);
      expect(slotOf(a, "slot")?.ends).toEqual(winner);
      expectSame(a, b);
    },
  );

  it("한 사람이 없애는 동안 다른 사람이 바꾸면 바꾼 때가 남는다", () => {
    const { a, b } = twoDocs(true);
    setCandidatesVoteEnd(a, FRI, MINJI);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    sync(a, b);
    setCandidatesVoteEnd(a, null, MINJI);
    setSlotVoteEnd(a, "slot", null, MINJI);
    setCandidatesVoteEnd(b, SAT, JUNHO);
    setSlotVoteEnd(b, "slot", SAT, JUNHO);
    sync(a, b);
    expect(readCandidatesVoteEnd(a)?.endsAt).toBe(SAT);
    expect(slotOf(a, "slot")?.ends?.endsAt).toBe(SAT);
    expectSame(a, b);
  });

  it("마감을 정하는 동안 남이 자리를 지우면 자리와 마감이 함께 없다", () => {
    const { a, b } = twoDocs(true);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    deletePin(b, "slot", { participantId: "junho", origin: ORIGIN });
    sync(a, b);
    expect(slotOf(a, "slot")).toBeUndefined();
    expectSame(a, b);
  });

  it("마감 뒤에 들어온 표도 센다. 문서는 표를 막지 않는다", () => {
    const { a, b } = twoDocs(true);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    setCandidatesVoteEnd(a, FRI, MINJI);
    vote(b, "p1", "junho", ORIGIN, () => SAT);
    sync(a, b);
    expect(readVotes(a).get("p1")).toEqual([
      { participantId: "junho", at: SAT },
    ]);
    expectSame(a, b);
  });

  it("마감을 정하는 것과 후보를 넣는 것은 서로 덮지 않는다", () => {
    const { a, b } = twoDocs(true);
    createDroppedPin(
      b,
      { position: { lat: 35.1, lng: 129 }, name: "밀면", category: "food" },
      { ...JUNHO, newId: () => "p2" },
    );
    setSlotPick(b, "slot", "p2", true, ORIGIN, () => 2);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    sync(a, b);
    expect(slotOf(a, "slot")?.picks).toEqual(["p1", "p2"]);
    expect(slotOf(a, "slot")?.ends?.endsAt).toBe(FRI);
    expectSame(a, b);
  });
});

describe("지우기, 되살리기, 되돌리기, 복사", () => {
  it("자리를 지웠다 되살리면 마감도 돌아온다", () => {
    const { a } = twoDocs(true);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    deletePin(a, "slot", { participantId: "minji", origin: ORIGIN });
    expect(restorePin(a, "slot", { origin: ORIGIN, dayCount: 3 }).status).toBe(
      "restored",
    );
    expect(slotOf(a, "slot")?.ends?.endsAt).toBe(FRI);
  });

  it("정하기, 바꾸기, 없애기는 되돌리기 한 단계씩이다", () => {
    const { a } = twoDocs(true);
    const undo = createTripUndo(a);
    const ctx = { ...MINJI, origin: undo.origin };
    setCandidatesVoteEnd(a, FRI, ctx);
    setSlotVoteEnd(a, "slot", FRI, ctx);
    setSlotVoteEnd(a, "slot", SAT, ctx);
    setCandidatesVoteEnd(a, null, ctx);

    expect(undo.undo()).toBe(true);
    expect(readCandidatesVoteEnd(a)?.endsAt).toBe(FRI);
    expect(undo.undo()).toBe(true);
    expect(slotOf(a, "slot")?.ends?.endsAt).toBe(FRI);
    expect(undo.undo()).toBe(true);
    expect(slotOf(a, "slot")).not.toHaveProperty("ends");
    expect(undo.undo()).toBe(true);
    expect(readCandidatesVoteEnd(a)).toBeNull();
    undo.destroy();
  });

  it("남이 나중에 바꾼 마감은 내 되돌리기가 지우지 않는다", () => {
    const { a, b } = twoDocs(true);
    const undo = createTripUndo(a);
    setCandidatesVoteEnd(a, FRI, { ...MINJI, origin: undo.origin });
    sync(a, b);
    setCandidatesVoteEnd(b, SAT, JUNHO);
    sync(a, b);
    undo.undo();
    sync(a, b);
    expect(readCandidatesVoteEnd(a)?.endsAt).toBe(SAT);
    expectSame(a, b);
    undo.destroy();
  });

  it("둘이 동시에 정하면 진 쪽 되돌리기는 아무것도 바꾸지 않고, 이긴 쪽 되돌리기는 마감을 없앤다", () => {
    const { a, b } = twoDocs(true);
    const undoA = createTripUndo(a);
    const undoB = createTripUndo(b);
    setCandidatesVoteEnd(a, FRI, { ...MINJI, origin: undoA.origin });
    setCandidatesVoteEnd(b, SAT, { ...JUNHO, origin: undoB.origin });
    sync(a, b);
    expect(readCandidatesVoteEnd(a)?.endsAt).toBe(FRI);

    expect(undoB.undo()).toBe(false);
    sync(a, b);
    expect(readCandidatesVoteEnd(a)?.endsAt).toBe(FRI);

    expect(undoA.undo()).toBe(true);
    sync(a, b);
    // 밑에 깔린 남의 값(토요일)은 되살리지 않는다(결정 0069).
    expect(readCandidatesVoteEnd(a)).toBeNull();
    expectSame(a, b);
    undoA.destroy();
    undoB.destroy();
  });

  it("남이 자리를 지우는 동안 바꾼 마감은 되살릴 때 지우기 전 값으로 돌아온다", () => {
    const { a, b } = twoDocs(true);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    sync(a, b);
    setSlotVoteEnd(a, "slot", SAT, MINJI);
    deletePin(b, "slot", JUNHO);
    sync(a, b);
    expect(slotOf(a, "slot")).toBeUndefined();
    expect(restorePin(b, "slot", { origin: ORIGIN, dayCount: 3 }).status).toBe(
      "restored",
    );
    sync(a, b);
    expect(slotOf(a, "slot")?.ends?.endsAt).toBe(FRI);
    expectSame(a, b);
  });

  it("여행을 복사해도 마감은 옮기지 않는다", () => {
    const { a } = twoDocs(true);
    setCandidatesVoteEnd(a, FRI, MINJI);
    setSlotVoteEnd(a, "slot", FRI, MINJI);
    let n = 0;
    const copy = new Y.Doc();
    applyTripCopy(
      copy,
      buildTripCopy(a, {
        sourceDays: 3,
        dayCount: 3,
        participantId: "minji",
        now: () => 9000,
        newId: () => `new-${(n += 1)}`,
      }),
    );
    expect(readCandidatesVoteEnd(copy)).toBeNull();
    const slot = readTripPins(copy).find((pin) => pin.slot);
    expect(slot?.slot?.title).toBe("점심");
    expect(slot?.slot).not.toHaveProperty("ends");
  });
});
