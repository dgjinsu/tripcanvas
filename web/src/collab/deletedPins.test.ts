import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addComment, readComments } from "./comments";
import {
  DELETED_KEEP_MS,
  DELETED_MAX,
  readDeletedPins,
  restorePin,
} from "./deletedPins";
import { confirmLodging, readLodging } from "./lodging";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  readPin,
  readPins,
  renamePin,
  type PinWriteContext,
} from "./pins";
import { confirmPin, readRoute, setPinDay } from "./route";
import { chooseForSlot, createSlot, setSlotPick } from "./slots";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import { readPinVoters, unvote, vote } from "./votes";

const ORIGIN = Symbol("test");
const SEOUL = { lat: 37.5665, lng: 126.978 };
const DAY = 86_400_000;
/** 테스트 시계. 2026-12-18 */
const NOW = Date.UTC(2026, 11, 18);

function ctx(overrides: Partial<PinWriteContext> = {}): PinWriteContext {
  return { participantId: "u1", origin: ORIGIN, now: () => NOW, ...overrides };
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

function twoDocs(setup: (doc: Y.Doc) => void): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  setup(a);
  sync(a, b);
  return [a, b];
}

/** 이 기능이 건드리는 맵을 모두 객체로 */
function snapshot(doc: Y.Doc): Record<string, unknown> {
  const maps: Record<string, Y.Map<unknown>> = { ...tripMaps(doc) };
  return Object.fromEntries(
    Object.entries(maps).map(([name, map]) => [name, map.toJSON()]),
  );
}

function expectSame(a: Y.Doc, b: Y.Doc): void {
  expect(snapshot(a)).toEqual(snapshot(b));
}

/** 표 둘, 댓글 하나, Day 2 동선에 든 확정 장소 p1 */
function richPin(doc: Y.Doc): void {
  createDroppedPin(
    doc,
    { position: SEOUL, name: "광장시장", category: "food" },
    ctx({ newId: () => "p1" }),
  );
  confirmPin(doc, "p1", 2, {
    participantId: "u2",
    origin: ORIGIN,
    now: () => NOW,
  });
  vote(doc, "p1", "u2", ORIGIN, () => NOW);
  vote(doc, "p1", "u3", ORIGIN, () => NOW);
  addComment(doc, "p1", "월요일은 쉬어요", {
    participantId: "u3",
    now: () => NOW,
    newId: () => "c1",
  });
}

const del = (doc: Y.Doc, pinId: string, by = "u1", at = NOW) =>
  deletePin(doc, pinId, { participantId: by, origin: ORIGIN, now: () => at });

const restore = (doc: Y.Doc, pinId: string, dayCount = 3, origin = ORIGIN) =>
  restorePin(doc, pinId, { origin, dayCount });

describe("지운 장소 기록", () => {
  it("지운 사람, 시각, 핀 값과 그 핀의 표, 댓글, 동선 자리를 한 값으로 남긴다", () => {
    const doc = new Y.Doc();
    richPin(doc);
    expect(del(doc, "p1", "u4")).toBe(true);

    expect(readPin(doc, "p1")).toBeNull();
    const record = tripMaps(doc).deletedPins.get("p1") as Record<
      string,
      unknown
    >;
    expect(record).toMatchObject({
      by: "u4",
      at: NOW,
      pin: {
        name: "광장시장",
        category: "food",
        position: SEOUL,
        createdBy: "u1",
        confirmed: { by: "u2", at: NOW },
      },
      stop: { day: 2 },
      votes: { "p1:u2": NOW, "p1:u3": NOW },
      comments: { "p1:c1": { by: "u3", at: NOW, text: "월요일은 쉬어요" } },
    });
    expect(readDeletedPins(doc, NOW)).toEqual([
      {
        id: "p1",
        by: "u4",
        at: NOW,
        name: "광장시장",
        category: "food",
        slot: false,
        confirmed: true,
        day: 2,
        votes: 2,
        comments: 1,
        nights: [],
      },
    ]);
  });

  it("카카오 핀은 장소 id와 검색어만 남는다. 카카오에서 받은 이름과 좌표는 없다", () => {
    const doc = new Y.Doc();
    createKakaoPin(
      doc,
      { placeId: "8217532", query: "부산 해운대" },
      ctx({ newId: () => "k1" }),
    );
    del(doc, "k1");
    const record = tripMaps(doc).deletedPins.get("k1") as {
      pin: Record<string, unknown>;
    };
    expect(record.pin).toEqual({
      kakao: { placeId: "8217532", query: "부산 해운대" },
      category: "other",
      createdBy: "u1",
      createdAt: NOW,
    });
    expect(readDeletedPins(doc, NOW)[0]).toMatchObject({
      query: "부산 해운대",
    });
    expect(readDeletedPins(doc, NOW)[0]?.name).toBeUndefined();
  });

  it("숙소 밤, 자리의 후보와 정한 장소도 남는다", () => {
    const doc = new Y.Doc();
    createDroppedPin(
      doc,
      { position: SEOUL, name: "한옥 스테이", category: "lodging" },
      ctx({ newId: () => "h1" }),
    );
    confirmLodging(doc, "h1", [1, 2], {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    createDroppedPin(
      doc,
      { position: SEOUL, name: "칼국수" },
      ctx({ newId: () => "f1" }),
    );
    createSlot(
      doc,
      { title: "둘째 날 점심", day: 2 },
      ctx({ newId: () => "s1" }),
    );
    setSlotPick(doc, "s1", "f1", true, ORIGIN, () => NOW);
    chooseForSlot(doc, "s1", "f1", {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });

    del(doc, "h1");
    del(doc, "f1");
    const { deletedPins } = tripMaps(doc);
    expect(deletedPins.get("h1")).toMatchObject({
      lodging: {
        "1": { pinId: "h1", by: "u2", at: NOW },
        "2": { pinId: "h1", by: "u2", at: NOW },
      },
    });
    expect(deletedPins.get("f1")).toMatchObject({
      slotPicks: { "s1:f1": NOW },
      choices: { s1: { pinId: "f1", by: "u2", at: NOW } },
    });
    expect(readDeletedPins(doc, NOW).map((p) => [p.id, p.nights])).toEqual([
      ["f1", []],
      ["h1", [1, 2]],
    ]);
  });

  it("최근에 지운 것부터 보이고, 30일 지난 것과 모양이 틀린 것은 보이지 않는다", () => {
    const doc = new Y.Doc();
    for (const id of ["a", "b", "c"]) {
      createDroppedPin(
        doc,
        { position: SEOUL, name: id },
        ctx({ newId: () => id }),
      );
    }
    del(doc, "a", "u1", NOW - 31 * DAY);
    del(doc, "b", "u1", NOW - DAY);
    del(doc, "c", "u1", NOW - 2 * DAY);
    tripMaps(doc).deletedPins.set("junk", { by: "u1", at: NOW });
    expect(readDeletedPins(doc, NOW).map((p) => p.id)).toEqual(["b", "c"]);
  });

  it("다음에 핀을 지울 때 30일 지난 기록을 버린다", () => {
    const doc = new Y.Doc();
    for (const id of ["old", "new"]) {
      createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => id }));
    }
    del(doc, "old", "u1", NOW - DELETED_KEEP_MS - 1);
    expect(tripMaps(doc).deletedPins.has("old")).toBe(true);
    del(doc, "new", "u1", NOW);
    expect(Array.from(tripMaps(doc).deletedPins.keys())).toEqual(["new"]);
  });

  it("200개를 넘으면 오래된 것부터 버린다", () => {
    const doc = new Y.Doc();
    const count = DELETED_MAX + 3;
    for (let i = 0; i < count; i++) {
      const id = `p${String(i).padStart(3, "0")}`;
      createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => id }));
      del(doc, id, "u1", NOW + i);
    }
    const kept = Array.from(tripMaps(doc).deletedPins.keys()).sort();
    expect(kept).toHaveLength(DELETED_MAX);
    expect(kept[0]).toBe("p003");
  });

  it("되돌리면 핀이 돌아오고 기록은 사라진다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    createDroppedPin(
      doc,
      { position: SEOUL },
      ctx({ newId: () => "p1", origin: undo.origin }),
    );
    deletePin(doc, "p1", {
      participantId: "u1",
      origin: undo.origin,
      now: () => NOW,
    });
    expect(readDeletedPins(doc, NOW)).toHaveLength(1);
    expect(undo.undo()).toBe(true);
    expect(readPin(doc, "p1")).not.toBeNull();
    expect(tripMaps(doc).deletedPins.size).toBe(0);
  });

  it("둘이 같은 핀을 동시에 지우면 기록이 하나 남는다", () => {
    const [a, b] = twoDocs(richPin);
    del(a, "p1", "u1");
    del(b, "p1", "u2");
    sync(a, b);
    expectSame(a, b);
    expect(readPins(a)).toEqual([]);
    expect(readDeletedPins(a, NOW)).toHaveLength(1);
    expect(["u1", "u2"]).toContain(readDeletedPins(a, NOW)[0]?.by);
  });
});

describe("되살리기", () => {
  it("같은 id로 핀과 표, 댓글, 동선 자리를 되살리고 기록을 지운다", () => {
    const doc = new Y.Doc();
    richPin(doc);
    const before = snapshot(doc);
    del(doc, "p1");

    expect(restore(doc, "p1")).toEqual({
      status: "restored",
      outsideDay: null,
      takenNights: [],
      takenSlots: [],
    });
    expect(snapshot(doc)).toEqual(before);
    expect(readRoute(doc, 3).days.get(2)).toEqual(["p1"]);
    expect(readPinVoters(doc, "p1")).toHaveLength(2);
    expect(readComments(doc).get("p1")).toHaveLength(1);
    expect(readDeletedPins(doc, NOW)).toEqual([]);
  });

  it("숙소 밤과 자리의 후보, 정한 장소도 되살린다", () => {
    const doc = new Y.Doc();
    createDroppedPin(
      doc,
      { position: SEOUL, category: "lodging" },
      ctx({ newId: () => "h1" }),
    );
    confirmLodging(doc, "h1", [1, 2], {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "f1" }));
    createSlot(doc, { title: "점심", day: 1 }, ctx({ newId: () => "s1" }));
    setSlotPick(doc, "s1", "f1", true, ORIGIN, () => NOW);
    chooseForSlot(doc, "s1", "f1", {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    const before = snapshot(doc);

    del(doc, "h1");
    del(doc, "f1");
    restore(doc, "f1");
    restore(doc, "h1");
    expect(snapshot(doc)).toEqual(before);
  });

  it("되살린 사이 다른 숙소로 정한 밤은 그대로 두고 알려 준다", () => {
    const doc = new Y.Doc();
    for (const id of ["h1", "h2"]) {
      createDroppedPin(
        doc,
        { position: SEOUL, category: "lodging" },
        ctx({ newId: () => id }),
      );
    }
    confirmLodging(doc, "h1", [1, 2], {
      participantId: "u1",
      origin: ORIGIN,
      now: () => NOW,
    });
    del(doc, "h1");
    confirmLodging(doc, "h2", [2], {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });

    expect(restore(doc, "h1")).toEqual({
      status: "restored",
      outsideDay: null,
      takenNights: [2],
      takenSlots: [],
    });
    const nights = readLodging(doc, 3).nights;
    expect(nights.get(1)?.pinId).toBe("h1");
    expect(nights.get(2)?.pinId).toBe("h2");
  });

  it("지운 사이 Day가 기간 밖이 되면 항목은 그대로 두고 Day 없는 확정 장소로 돌아온다", () => {
    const doc = new Y.Doc();
    createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "p1" }));
    confirmPin(doc, "p1", 4, { participantId: "u1", origin: ORIGIN });
    del(doc, "p1");

    expect(restore(doc, "p1", 3)).toEqual({
      status: "restored",
      outsideDay: 4,
      takenNights: [],
      takenSlots: [],
    });
    expect(readRoute(doc, 3).unscheduled).toEqual(["p1"]);
    // 기간을 다시 늘리면 그 Day로 돌아온다.
    expect(readRoute(doc, 4).days.get(4)).toEqual(["p1"]);
  });

  it("그사이 남이 그 핀에 단 표는 덮지 않는다", () => {
    const [a, b] = twoDocs(richPin);
    del(a, "p1");
    // b는 아직 지운 것을 모르고 다른 시각으로 표를 다시 쓴다(고아가 된다).
    tripMaps(b).votes.set("p1:u2", NOW + 5);
    sync(a, b);
    restore(a, "p1");
    sync(a, b);
    expectSame(a, b);
    expect(tripMaps(a).votes.get("p1:u2")).toBe(NOW + 5);
  });

  it("핀이 이미 있거나 기록이 없으면 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    richPin(doc);
    const before = Y.encodeStateVector(doc);
    expect(restore(doc, "p1")).toEqual({ status: "live" });
    expect(restore(doc, "nope")).toEqual({ status: "gone" });
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it("되살리기를 되돌리면 다시 지워지고 기록이 돌아온다", () => {
    const doc = new Y.Doc();
    richPin(doc);
    del(doc, "p1");
    const undo = createTripUndo(doc);
    restore(doc, "p1", 3, undo.origin);
    expect(undo.undo()).toBe(true);
    expect(readPin(doc, "p1")).toBeNull();
    expect(readDeletedPins(doc, NOW).map((p) => p.id)).toEqual(["p1"]);
    expect(undo.redo()).toBe(true);
    expect(readPin(doc, "p1")?.name).toBe("광장시장");
  });

  it("둘이 동시에 되살려도 핀은 하나이고 두 문서가 같아진다", () => {
    const [a, b] = twoDocs((doc) => {
      richPin(doc);
      del(doc, "p1");
    });
    expect(restore(a, "p1").status).toBe("restored");
    expect(restore(b, "p1").status).toBe("restored");
    sync(a, b);
    expectSame(a, b);
    expect(readPins(a).map((p) => p.id)).toEqual(["p1"]);
    expect(readPin(a, "p1")?.name).toBe("광장시장");
    expect(readPinVoters(a, "p1")).toHaveLength(2);
    expect(readDeletedPins(a, NOW)).toEqual([]);
  });

  it("한 사람이 되살리는 동안 다른 사람이 되살렸다 다시 지우면, 핀과 목록 중 한쪽에만 보인다", () => {
    for (const first of ["a", "b"] as const) {
      const [a, b] = twoDocs((doc) => {
        richPin(doc);
        del(doc, "p1");
      });
      // 누가 이기는지는 clientID가 정한다. 둘 다 시험한다.
      a.clientID = first === "a" ? 1 : 2;
      b.clientID = first === "a" ? 2 : 1;
      restore(a, "p1");
      restore(b, "p1");
      del(b, "p1", "u2", NOW + 1);
      sync(a, b);
      expectSame(a, b);
      const live = readPin(a, "p1") !== null;
      const listed = readDeletedPins(a, NOW + 1).some((p) => p.id === "p1");
      expect(live).not.toBe(listed);
    }
  });

  it("남이 되살린 뒤 내가 지우기를 되돌리면 아무것도 바꾸지 않는다", () => {
    const [a, b] = twoDocs(richPin);
    const undo = createTripUndo(a);
    deletePin(a, "p1", {
      participantId: "u1",
      origin: undo.origin,
      now: () => NOW,
    });
    sync(a, b);
    renamePin(b, "p1", "x", ORIGIN); // 지워진 핀이라 false다
    restore(b, "p1");
    renamePin(b, "p1", "광장시장 먹자골목", ORIGIN);
    sync(a, b);

    expect(undo.undo()).toBe(false);
    sync(a, b);
    expectSame(a, b);
    expect(readPin(a, "p1")?.name).toBe("광장시장 먹자골목");
    expect(readPinVoters(a, "p1")).toHaveLength(2);
    expect(readDeletedPins(a, NOW)).toEqual([]);
  });

  it("남이 되살린 뒤 표와 Day를 뺐으면, 내가 지우기를 되돌려도 다시 붙지 않는다", () => {
    const [a, b] = twoDocs(richPin);
    const undo = createTripUndo(a);
    deletePin(a, "p1", {
      participantId: "u1",
      origin: undo.origin,
      now: () => NOW,
    });
    sync(a, b);
    restore(b, "p1");
    unvote(b, "p1", "u2", ORIGIN);
    setPinDay(b, "p1", null, ORIGIN);
    sync(a, b);
    const before = snapshot(a);

    expect(undo.undo()).toBe(false);
    expect(snapshot(a)).toEqual(before);
    sync(a, b);
    expectSame(a, b);
    expect(readPinVoters(a, "p1").map((v) => v.participantId)).toEqual(["u3"]);
    expect(readRoute(a, 3).days.get(2) ?? []).toEqual([]);
  });

  it("오래된 기록을 버린 지우기도, 남이 되살렸으면 되돌리기가 아무것도 바꾸지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "old" }));
      del(doc, "old", "u1", NOW - 31 * DAY);
      richPin(doc);
    });
    const undo = createTripUndo(a);
    deletePin(a, "p1", {
      participantId: "u1",
      origin: undo.origin,
      now: () => NOW,
    });
    expect(tripMaps(a).deletedPins.has("old")).toBe(false);
    sync(a, b);
    restore(b, "p1");
    sync(a, b);
    const before = snapshot(a);

    expect(undo.undo()).toBe(false);
    expect(snapshot(a)).toEqual(before);
  });

  it("남이 되살린 핀을 두고 내 되살리기를 다시 하면 아무것도 바꾸지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      richPin(doc);
      del(doc, "p1");
    });
    const undo = createTripUndo(a);
    restore(a, "p1", 3, undo.origin);
    undo.undo();
    sync(a, b);
    restore(b, "p1");
    renamePin(b, "p1", "광장시장 먹자골목", ORIGIN);
    sync(a, b);

    expect(undo.redo()).toBe(false);
    sync(a, b);
    expectSame(a, b);
    expect(readPin(a, "p1")?.name).toBe("광장시장 먹자골목");
  });

  it("되돌린 지우기를 다시 하기 전에 남이 지웠다 되살렸으면, 다시 하기가 아무것도 바꾸지 않는다", () => {
    const [a, b] = twoDocs(richPin);
    const undo = createTripUndo(a);
    deletePin(a, "p1", {
      participantId: "u1",
      origin: undo.origin,
      now: () => NOW,
    });
    expect(undo.undo()).toBe(true);
    sync(a, b);
    del(b, "p1", "u2");
    restore(b, "p1");
    renamePin(b, "p1", "광장시장 먹자골목", ORIGIN);
    sync(a, b);
    const before = snapshot(a);

    expect(undo.redo()).toBe(false);
    expect(snapshot(a)).toEqual(before);
    expect(tripMaps(a).deletedPins.has("p1")).toBe(false);
  });

  it("지워진 장소나 숙소가 아닌 핀을 가리키는 밤과 자리는 비었다고 보고 돌려놓는다", () => {
    const doc = new Y.Doc();
    for (const id of ["h1", "f1", "q1"]) {
      createDroppedPin(
        doc,
        { position: SEOUL, category: id === "h1" ? "lodging" : "food" },
        ctx({ newId: () => id }),
      );
    }
    confirmLodging(doc, "h1", [1], {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    createSlot(doc, { title: "점심", day: 1 }, ctx({ newId: () => "s1" }));
    chooseForSlot(doc, "s1", "f1", {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    del(doc, "h1");
    del(doc, "f1");
    const { lodging, pins } = tripMaps(doc);
    // 숙소가 아닌 핀을 가리키는 밤, 지워진 핀을 가리키는 정한 장소
    lodging.set("1", { pinId: "q1", by: "u2", at: NOW });
    (pins.get("s1") as Y.Map<unknown>).set("choice", {
      pinId: "gone",
      by: "u2",
      at: NOW,
    });

    expect(restore(doc, "h1")).toMatchObject({ takenNights: [] });
    expect(restore(doc, "f1")).toMatchObject({ takenSlots: [] });
    expect(readLodging(doc, 2).nights.get(1)?.pinId).toBe("h1");
    expect(readPin(doc, "s1")?.slot?.choice?.pinId).toBe("f1");
  });

  it("정한 장소가 그사이 숙소가 되어 자리를 채울 수 없으면 비었다고 보고 돌려놓는다", () => {
    const doc = new Y.Doc();
    for (const id of ["f1", "f2"]) {
      createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => id }));
    }
    createSlot(doc, { title: "점심", day: 1 }, ctx({ newId: () => "s1" }));
    const pick = { participantId: "u2", origin: ORIGIN, now: () => NOW };
    chooseForSlot(doc, "s1", "f1", pick);
    del(doc, "f1");
    chooseForSlot(doc, "s1", "f2", pick);
    (tripMaps(doc).pins.get("f2") as Y.Map<unknown>).set("category", "lodging");

    expect(restore(doc, "f1")).toMatchObject({ takenSlots: [] });
    expect(readPin(doc, "s1")?.slot?.choice?.pinId).toBe("f1");
  });

  it("그사이 다른 장소로 정한 자리는 그대로 두고 알려 준다", () => {
    const doc = new Y.Doc();
    for (const id of ["f1", "f2"]) {
      createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => id }));
    }
    createSlot(doc, { title: "점심", day: 1 }, ctx({ newId: () => "s1" }));
    const pick = { participantId: "u2", origin: ORIGIN, now: () => NOW };
    chooseForSlot(doc, "s1", "f1", pick);
    del(doc, "f1");
    chooseForSlot(doc, "s1", "f2", pick);

    expect(restore(doc, "f1")).toMatchObject({ takenSlots: ["s1"] });
    expect(readPin(doc, "s1")?.slot?.choice?.pinId).toBe("f2");
  });

  it("되살리는 동안 남이 같은 밤에 다른 숙소를 정하면 한 결과로 맞춰진다", () => {
    const [a, b] = twoDocs((doc) => {
      for (const id of ["h1", "h2"]) {
        createDroppedPin(
          doc,
          { position: SEOUL, category: "lodging" },
          ctx({ newId: () => id }),
        );
      }
      confirmLodging(doc, "h1", [1], {
        participantId: "u1",
        origin: ORIGIN,
        now: () => NOW,
      });
      del(doc, "h1");
    });
    restore(a, "h1");
    confirmLodging(b, "h2", [1], {
      participantId: "u2",
      origin: ORIGIN,
      now: () => NOW,
    });
    sync(a, b);
    expectSame(a, b);
    expect(["h1", "h2"]).toContain(readLodging(a, 2).nights.get(1)?.pinId);
  });

  describe("해외 장소 핀(결정 0088)", () => {
    const OSAKA = { lat: 34.6873, lng: 135.5262 };
    const osakaCastle = (doc: Y.Doc) =>
      createDroppedPin(
        doc,
        { position: OSAKA, name: "Osaka Castle", osm: "way/1" },
        ctx({ newId: () => "o1" }),
      );

    it("지우는 사이 남이 이름을 고쳐도 되살리면 OpenStreetMap id가 돌아온다", () => {
      const [a, b] = twoDocs(osakaCastle);
      del(a, "o1");
      renamePin(b, "o1", "오사카성", ORIGIN);
      sync(a, b);
      expect(restore(a, "o1").status).toBe("restored");
      sync(a, b);
      expectSame(a, b);
      expect(readPin(b, "o1")).toMatchObject({
        kind: "dropped",
        position: OSAKA,
        osm: "way/1",
      });
    });

    it("지우기를 되돌려도 OpenStreetMap id가 남는다", () => {
      const [a, b] = twoDocs(osakaCastle);
      const undo = createTripUndo(a);
      deletePin(a, "o1", {
        participantId: "u1",
        origin: undo.origin,
        now: () => NOW,
      });
      sync(a, b);
      expect(undo.undo()).toBe(true);
      sync(a, b);
      expectSame(a, b);
      expect(readPin(b, "o1")).toMatchObject({
        osm: "way/1",
        name: "Osaka Castle",
      });
    });
  });
});
