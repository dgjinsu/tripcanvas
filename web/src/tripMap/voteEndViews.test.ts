import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { readLodging } from "../collab/lodging";
import { createDroppedPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import {
  chooseForSlot,
  createSlot,
  readTripPins,
  setSlotPick,
} from "../collab/slots";
import { setCandidatesVoteEnd, setSlotVoteEnd } from "../collab/voteEnds";
import { readVotes, vote } from "../collab/votes";
import { buildDecisions } from "./decisions";
import { buildCandidateRows } from "./pinViews";
import {
  isPast,
  isVoteEnded,
  passedCut,
  placeVoteEnds,
  voteEndTimes,
  voteResult,
  withCopula,
} from "./voteEndViews";

const CTX = { participantId: "minji", origin: "test", now: () => 1 };

const place = (doc: Y.Doc, id: string) =>
  createDroppedPin(
    doc,
    { position: { lat: 33, lng: 126 }, name: id, category: "food" },
    { ...CTX, newId: () => id, now: () => doc.getMap("pins").size },
  );
const slot = (doc: Y.Doc, id: string) =>
  createSlot(
    doc,
    { title: id, day: 1, category: "food" },
    { ...CTX, newId: () => id, now: () => doc.getMap("pins").size },
  );
const pick = (doc: Y.Doc, slotId: string, pinId: string) =>
  setSlotPick(doc, slotId, pinId, true, "test");

describe("장소가 따르는 마감", () => {
  it("마감이 없으면 자리의 후보만 넣는다. 어느 자리를 따르는지 알린다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    place(doc, "카페");
    slot(doc, "점심");
    pick(doc, "점심", "국밥");
    expect(Object.fromEntries(placeVoteEnds(readTripPins(doc), null))).toEqual({
      국밥: { endsAt: null, slotId: "점심" },
    });
  });

  it("후보 목록의 마감은 자리의 후보가 아닌 장소에만 걸린다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    place(doc, "카페");
    slot(doc, "점심");
    pick(doc, "점심", "국밥");
    const ends = placeVoteEnds(readTripPins(doc), {
      endsAt: 100,
      by: null,
      at: null,
    });
    expect(Object.fromEntries(ends)).toEqual({
      카페: { endsAt: 100, slotId: null },
      // 자리에 마감이 없으면 후보 목록에 마감이 있어도 마감이 없다.
      국밥: { endsAt: null, slotId: "점심" },
    });
  });

  it("여러 자리의 후보면 가장 이른 마감의 자리를 따른다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    slot(doc, "점심");
    slot(doc, "저녁");
    slot(doc, "야식");
    pick(doc, "점심", "국밥");
    pick(doc, "저녁", "국밥");
    pick(doc, "야식", "국밥");
    setSlotVoteEnd(doc, "저녁", 300, CTX);
    setSlotVoteEnd(doc, "야식", 200, CTX);
    const ends = placeVoteEnds(readTripPins(doc), null);
    expect(ends.get("국밥")).toEqual({ endsAt: 200, slotId: "야식" });
  });

  it("정한 자리는 아무것도 막지 않는다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    place(doc, "냉면");
    slot(doc, "점심");
    pick(doc, "점심", "국밥");
    pick(doc, "점심", "냉면");
    setSlotVoteEnd(doc, "점심", 100, CTX);
    chooseForSlot(doc, "점심", "냉면", CTX);
    const pins = readTripPins(doc);
    expect(placeVoteEnds(pins, null).size).toBe(0);
    expect(voteEndTimes(pins, null)).toEqual([]);
  });

  it("마감이 지났는지는 지나간 마감 가운데 가장 늦은 때로 본다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    place(doc, "카페");
    slot(doc, "점심");
    pick(doc, "점심", "국밥");
    setSlotVoteEnd(doc, "점심", 200, CTX);
    const pins = readTripPins(doc);
    const list = { endsAt: 100, by: null, at: null };
    const ends = placeVoteEnds(pins, list);
    const times = voteEndTimes(pins, list);
    expect(times).toEqual([100, 200]);

    const before = passedCut(times, 99);
    expect(before).toBe(0);
    expect(isVoteEnded(ends, "카페", before)).toBe(false);

    const between = passedCut(times, 150);
    expect(between).toBe(100);
    expect(isVoteEnded(ends, "카페", between)).toBe(true);
    expect(isVoteEnded(ends, "국밥", between)).toBe(false);

    const after = passedCut(times, 200);
    expect(after).toBe(200);
    expect(isVoteEnded(ends, "국밥", after)).toBe(true);
    expect(isPast(201, after)).toBe(false);
    expect(isVoteEnded(ends, "없는 핀", after)).toBe(false);
  });
});

describe("마감된 투표의 결과", () => {
  const rows = (doc: Y.Doc) =>
    buildCandidateRows(readTripPins(doc), new Map(), readVotes(doc));

  it("표가 없으면 none이다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    expect(voteResult(rows(doc))).toEqual({ kind: "none" });
    expect(voteResult([])).toEqual({ kind: "none" });
  });

  it("1등이 하나면 top, 둘 이상이면 tie다", () => {
    const doc = new Y.Doc();
    place(doc, "국밥");
    place(doc, "냉면");
    vote(doc, "냉면", "minji", "test");
    const top = voteResult(rows(doc));
    expect(top.kind === "top" && top.row.id).toBe("냉면");

    vote(doc, "국밥", "jun", "test");
    const tie = voteResult(rows(doc));
    expect(tie.kind === "tie" && tie.rows.map((row) => row.id).sort()).toEqual([
      "국밥",
      "냉면",
    ]);
  });
});

describe("정할 것 목록의 마감", () => {
  it("정하지 않은 자리에 마감 글을 붙이고, 지나면 투표 마감이라고 적는다", () => {
    const doc = new Y.Doc();
    place(doc, "성산");
    confirmPin(doc, "성산", 1, CTX);
    slot(doc, "점심");
    slot(doc, "저녁");
    setSlotVoteEnd(doc, "점심", 100, CTX);
    setCandidatesVoteEnd(doc, 50, CTX);
    const build = (cut: number) =>
      buildDecisions({
        pins: readTripPins(doc),
        route: readRoute(doc, 1),
        lodging: readLodging(doc, 1),
        votes: readVotes(doc),
        dayCount: 1,
        ends: { cut, text: (endsAt) => `${endsAt}시` },
      });
    const notes = (cut: number) =>
      Object.fromEntries(
        build(cut).flatMap((d) =>
          d.kind === "slot" ? [[d.id, [d.note, d.ended ?? false]]] : [],
        ),
      );
    expect(notes(0)).toEqual({
      점심: ["아직 후보가 없어요 · 100시 마감", false],
      저녁: ["아직 후보가 없어요", false],
    });
    expect(notes(100)).toEqual({
      점심: ["아직 후보가 없어요 · 투표 마감", true],
      저녁: ["아직 후보가 없어요", false],
    });
  });
});

describe("이에요/예요", () => {
  it("받침을 보고 고른다", () => {
    expect(withCopula("국밥")).toBe("국밥이에요");
    expect(withCopula("카페")).toBe("카페예요");
  });
});
