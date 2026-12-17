import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { confirmLodging, readLodging } from "../collab/lodging";
import { createDroppedPin, type Category } from "../collab/pins";
import { confirmPin, moveStop, readRoute, setPinDay } from "../collab/route";
import { setPinArriveAt } from "../collab/schedule";
import {
  chooseForSlot,
  createSlot,
  readTripPins,
  setSlotPick,
} from "../collab/slots";
import { readVotes, vote } from "../collab/votes";
import {
  buildDecisions,
  candidatesText,
  openCount,
  slotOptions,
} from "./decisions";
import { buildCandidateRows, buildPinViews, buildRowsFor } from "./pinViews";

const CTX = { participantId: "minji", origin: "test" };

const place = (doc: Y.Doc, id: string, category: Category = "food") =>
  createDroppedPin(
    doc,
    { position: { lat: 33, lng: 126 }, name: id, category },
    { ...CTX, newId: () => id, now: () => doc.getMap("pins").size },
  );
const slot = (doc: Y.Doc, id: string, day: number, title = id) =>
  createSlot(
    doc,
    { title, day, category: "food" },
    { ...CTX, newId: () => id, now: () => doc.getMap("pins").size },
  );

const read = (doc: Y.Doc, dayCount = 3) => {
  const pins = readTripPins(doc);
  const route = readRoute(doc, dayCount);
  const votes = readVotes(doc);
  const lodging = readLodging(doc, dayCount);
  const decisions = buildDecisions({ pins, route, lodging, votes, dayCount });
  return { pins, route, votes, lodging, decisions };
};

describe("정할 것", () => {
  it("Day와 동선 순서로 놓고, 정하지 않은 밤의 숙소를 그날 끝에 둔다", () => {
    const doc = new Y.Doc();
    place(doc, "성산");
    confirmPin(doc, "성산", 1, CTX);
    slot(doc, "점심", 1);
    slot(doc, "저녁", 1);
    slot(doc, "카페", 3);
    slot(doc, "언젠가", 2);
    moveStop(doc, "저녁", 1, null, "성산", "test");
    setPinDay(doc, "언젠가", null, "test");
    setPinArriveAt(doc, "저녁", 1080, "test");
    place(doc, "호텔", "lodging");
    confirmLodging(doc, "호텔", [2], CTX);
    const { decisions } = read(doc);
    expect(
      decisions.map((d) => (d.kind === "slot" ? d.where : `${d.night}박`)),
    ).toEqual([
      "Day 1 · 1번째 · 18:00",
      "Day 1 · 3번째",
      "1박",
      "Day 3 · 1번째",
      "Day를 정하지 않음",
    ]);
    expect(openCount(decisions)).toBe(5);
  });

  it("정한 자리는 남기고 수에서는 뺀다", () => {
    const doc = new Y.Doc();
    slot(doc, "점심", 1);
    place(doc, "국밥");
    setSlotPick(doc, "점심", "국밥", true, "test");
    vote(doc, "국밥", "minji", "test");
    chooseForSlot(doc, "점심", "국밥", CTX);
    const { decisions } = read(doc, 1);
    expect(decisions).toEqual([
      {
        kind: "slot",
        id: "점심",
        day: 1,
        where: "Day 1 · 1번째",
        title: "점심",
        done: true,
        note: "후보 1곳 · 최다 1표",
      },
    ]);
    expect(openCount(decisions)).toBe(0);
  });

  it("후보 글은 표가 없으면 수만, 맨 위가 같으면 동점을 적는다", () => {
    const voters = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ participantId: `${i}`, at: 1 }));
    const votes = new Map([
      ["a", voters(2)],
      ["b", voters(2)],
      ["c", voters(1)],
    ]);
    expect(candidatesText([], votes)).toBe("아직 후보가 없어요");
    expect(candidatesText(["x", "y"], votes)).toBe("후보 2곳");
    expect(candidatesText(["a", "c"], votes)).toBe("후보 2곳 · 최다 2표");
    expect(candidatesText(["a", "b", "c"], votes)).toBe(
      "후보 3곳 · 2표로 동점",
    );
  });
});

describe("자리를 그리기", () => {
  it("고를 장소는 같은 카테고리가 먼저고, 숙소와 확정한 장소와 자리는 없다", () => {
    const doc = new Y.Doc();
    slot(doc, "점심", 1);
    slot(doc, "저녁", 1);
    place(doc, "박물관", "sight");
    place(doc, "국밥");
    place(doc, "확정");
    confirmPin(doc, "확정", 1, CTX);
    place(doc, "호텔", "lodging");
    place(doc, "뺏긴 곳");
    chooseForSlot(doc, "저녁", "뺏긴 곳", CTX);
    const { pins } = read(doc);
    const lunch = pins.find((p) => p.id === "점심")!;
    expect(slotOptions(lunch, pins).map((p) => p.id)).toEqual([
      "국밥",
      "박물관",
    ]);
  });

  it("정하기 전에는 지도에 없고, 정하면 그 자리의 번호로 한 번만 그린다", () => {
    const doc = new Y.Doc();
    place(doc, "성산");
    confirmPin(doc, "성산", 1, CTX);
    slot(doc, "점심", 1);
    place(doc, "국밥");
    setSlotPick(doc, "점심", "국밥", true, "test");
    const draw = () => {
      const { pins, route, votes } = read(doc);
      const places = new Map();
      return {
        views: buildPinViews({
          pins,
          places,
          drags: new Map(),
          selections: new Map(),
          previews: [],
          canEdit: true,
          votes,
          route,
        }).map((v) => [v.id, v.label, v.kind, v.number, v.draggable]),
        candidates: buildCandidateRows(pins, places, votes).map((r) => r.id),
        row: buildRowsFor(["점심"], pins, places, votes)[0],
      };
    };
    const before = draw();
    expect(before.views).toEqual([
      ["성산", "성산", "stop", 1, true],
      ["국밥", "국밥", "candidate", undefined, true],
    ]);
    expect(before.candidates).toEqual(["국밥"]);
    expect(before.row).toMatchObject({
      label: "점심",
      located: "ok",
      slot: { open: true, note: "투표로 정할 자리 · 후보 1곳" },
    });

    chooseForSlot(doc, "점심", "국밥", CTX);
    const after = draw();
    expect(after.views).toEqual([
      ["성산", "성산", "stop", 1, true],
      ["점심", "국밥", "stop", 2, undefined],
    ]);
    expect(after.candidates).toEqual([]);
    expect(after.row).toMatchObject({
      label: "국밥",
      slot: { open: false, note: "점심" },
    });
  });
});
