import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addComment, deleteComment, readComments } from "./comments";
import {
  buildDemoImport,
  countDemoImport,
  openTripSnapshot,
  snapshotTripDoc,
  type DemoPlace,
} from "./demoImport";
import { addExpense, deleteExpense, readExpenses } from "./expenses";
import { confirmLodging, readLodging } from "./lodging";
import { mentionToken } from "./mentions";
import {
  addPackingItem,
  EACH,
  readPacking,
  setPacked,
  setPackingAssignee,
} from "./packing";
import { createDroppedPin, createKakaoPin, deletePin, readPins } from "./pins";
import { confirmPin, readRoute } from "./route";
import { tripMaps } from "./tripDoc";
import { applyTripCopy } from "./tripCopy";
import { readVotes, unvote, vote } from "./votes";

// 견본 가져오기(결정 0102). 여행 복사(0079) 위에 내 표, 내 댓글, 준비물, 가계부를 더 옮긴다.

const origin = Symbol("test");
const ME = "demo-me";
const FRIEND = "demo-minji";
const NEW_ME = "p-new";
const NAMES: Record<string, string> = {
  [ME]: "여행자",
  [FRIEND]: "민지(견본)",
};
const PLACES: Record<string, DemoPlace> = {
  "demo-태종대": { name: "태종대", position: { lat: 35.0516, lng: 129.0872 } },
};

function counter(prefix: string) {
  let n = 0;
  return () => `${prefix}-${String(++n).padStart(3, "0")}`;
}

/** 3일짜리 견본. 친구와 내가 함께 쓴 것이 섞여 있다 */
function demoDoc() {
  const doc = new Y.Doc();
  const newId = counter("src");
  const at = (t: number) => () => t;
  const mine = { participantId: ME, origin, newId, now: at(1000) };
  const friends = { participantId: FRIEND, origin, newId, now: at(2000) };
  const gamcheon = createDroppedPin(
    doc,
    {
      name: "감천문화마을",
      category: "sight",
      position: { lat: 35.1, lng: 129 },
    },
    friends,
  );
  const searched = createKakaoPin(
    doc,
    { placeId: "demo-태종대", query: "태종대", category: "sight" },
    { ...mine, now: at(3000) },
  );
  const unknown = createKakaoPin(
    doc,
    { placeId: "demo-없는곳", query: "부산 어딘가" },
    { ...mine, now: at(4000) },
  );
  const hotel = createDroppedPin(
    doc,
    {
      name: "파도소리",
      category: "lodging",
      position: { lat: 35.16, lng: 129.16 },
    },
    { ...friends, now: at(5000) },
  );
  confirmPin(doc, gamcheon, 1, friends);
  confirmPin(doc, searched, 3, mine);
  confirmLodging(doc, hotel, [1, 2], { participantId: FRIEND, origin });

  vote(doc, gamcheon, ME, origin, at(6000));
  vote(doc, gamcheon, FRIEND, origin, at(6100));
  vote(doc, hotel, FRIEND, origin, at(6200));

  addComment(doc, gamcheon, "오르막이 많아요", {
    participantId: FRIEND,
    now: at(7000),
  });
  addComment(
    doc,
    gamcheon,
    `${mentionToken(FRIEND)} 같이 가요 ${mentionToken(ME)}`,
    { participantId: ME, now: at(7100) },
  );

  const battery = addPackingItem(
    doc,
    { text: "보조 배터리", each: false },
    { origin, newId },
  ) as string;
  const mat = addPackingItem(
    doc,
    { text: "돗자리", each: false },
    { origin, newId },
  ) as string;
  const idCard = addPackingItem(
    doc,
    { text: "신분증", each: true },
    { origin, newId },
  ) as string;
  const towel = addPackingItem(
    doc,
    { text: "수건", each: false },
    { origin, newId },
  ) as string;
  setPackingAssignee(doc, battery, FRIEND, origin);
  setPackingAssignee(doc, mat, ME, origin);
  setPacked(doc, battery, true, { participantId: FRIEND, origin });
  setPacked(doc, mat, true, { participantId: ME, origin, now: at(8000) });
  setPacked(doc, idCard, true, { participantId: FRIEND, origin });
  setPacked(doc, idCard, true, { participantId: ME, origin, now: at(8100) });
  void towel;

  addExpense(
    doc,
    {
      text: "택시",
      money: { currency: "KRW", amount: 12_000, rate: 1 },
      payer: FRIEND,
      sharers: [ME, FRIEND],
      day: 3,
    },
    { origin, newId },
  );
  addExpense(
    doc,
    {
      text: "어묵",
      money: { currency: "JPY", amount: 500, rate: 9 },
      payer: ME,
      sharers: [ME],
      day: null,
    },
    { origin, newId },
  );
  return { doc, gamcheon, searched, unknown, hotel };
}

function importOf(source: Y.Doc, dayCount = 3, prefix = "new") {
  return buildDemoImport(source, {
    sourceDays: 3,
    dayCount,
    participantId: NEW_ME,
    sourceMe: ME,
    placeOf: (id) => PLACES[id] ?? null,
    nameOf: (id) => NAMES[id] ?? null,
    now: () => 9000,
    newId: counter(prefix),
  });
}

function fresh(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  applyTripCopy(doc, update);
  return doc;
}

function json(doc: Y.Doc) {
  return Object.fromEntries(
    Object.entries(tripMaps(doc)).map(
      ([name, map]: [string, Y.Map<unknown>]) => [name, map.toJSON()],
    ),
  );
}

function pinByName(doc: Y.Doc, name: string) {
  const pin = readPins(doc).find((p) => p.name === name);
  if (!pin) {
    throw new Error(`${name} 핀이 없다`);
  }
  return pin;
}

describe("buildDemoImport", () => {
  it("견본 친구의 id를 하나도 남기지 않는다. 만든 사람, 확정한 사람은 모두 새 나다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    const text = JSON.stringify(json(copy));
    expect(text).not.toContain("demo-");
    for (const pin of readPins(copy)) {
      expect(pin.createdBy).toBe(NEW_ME);
    }
    const gamcheon = pinByName(copy, "감천문화마을");
    expect(gamcheon.confirmed?.by).toBe(NEW_ME);
    expect(readLodging(copy, 3).nights.get(1)?.by).toBe(NEW_ME);
  });

  it("동선과 숙소 확정은 여행 복사처럼 옮긴다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    const route = readRoute(copy, 3);
    expect(route.days.get(1)).toEqual([pinByName(copy, "감천문화마을").id]);
    expect(route.days.get(3)).toEqual([pinByName(copy, "태종대").id]);
    expect([...readLodging(copy, 3).nights.keys()]).toEqual([1, 2]);
  });

  it("견본 검색의 핀은 이름과 위치가 든 직접 핀이 된다. 모르는 장소는 검색어를 이름으로 두고 위치가 없다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    const taejongdae = pinByName(copy, "태종대");
    expect(taejongdae.kind).toBe("dropped");
    expect(taejongdae.kind === "dropped" && taejongdae.position).toEqual({
      lat: 35.0516,
      lng: 129.0872,
    });
    const unknown = pinByName(copy, "부산 어딘가");
    expect(unknown.kind === "dropped" && unknown.position).toBeNull();
    expect(readPins(copy).some((pin) => pin.kind === "kakao")).toBe(false);
  });

  it("내 표만 새 나로 옮기고 투표한 시각을 지킨다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    const votes = readVotes(copy);
    expect(votes.get(pinByName(copy, "감천문화마을").id)).toEqual([
      { participantId: NEW_ME, at: 6000 },
    ]);
    // 친구만 투표한 숙소에는 표가 없다.
    expect(votes.get(pinByName(copy, "파도소리").id)).toBeUndefined();
  });

  it("내 댓글만 옮긴다. 견본 친구를 부른 자리는 글로, 나를 부른 자리는 새 나로 바꾼다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    const comments = readComments(copy).get(pinByName(copy, "감천문화마을").id);
    expect(comments).toEqual([
      {
        id: expect.any(String) as string,
        pinId: pinByName(copy, "감천문화마을").id,
        by: NEW_ME,
        at: 7100,
        text: `@민지(견본) 같이 가요 ${mentionToken(NEW_ME)}`,
        mentions: [NEW_ME],
      },
    ]);
  });

  it("준비물은 나에게 맡긴 것만 새 나에게 두고, 내 체크만 옮긴다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc));
    expect(
      readPacking(copy).map(({ text, assignee, packed, packedBy }) => ({
        text,
        assignee,
        packed,
        packedBy,
      })),
    ).toEqual([
      // 친구에게 맡겨 친구가 챙긴 것은 맡은 사람도 체크도 없다.
      { text: "보조 배터리", assignee: null, packed: null, packedBy: [] },
      {
        text: "돗자리",
        assignee: NEW_ME,
        packed: { by: NEW_ME },
        packedBy: [],
      },
      { text: "신분증", assignee: EACH, packed: null, packedBy: [NEW_ME] },
      { text: "수건", assignee: null, packed: null, packedBy: [] },
    ]);
    const checks = tripMaps(copy).packingChecks.toJSON();
    expect(Object.values(checks)).toEqual(
      expect.arrayContaining([{ by: NEW_ME, at: 8000 }, 8100]),
    );
  });

  it("가계부는 줄을 모두 옮기고 낸 사람과 나눌 사람을 새 나로 바꾼다. 새 기간 밖의 Day는 뺀다", () => {
    const { doc } = demoDoc();
    const copy = fresh(importOf(doc, 2));
    expect(
      readExpenses(copy).map(({ text, money, payer, sharers, day }) => ({
        text,
        money,
        payer,
        sharers,
        day,
      })),
    ).toEqual([
      {
        text: "택시",
        money: { currency: "KRW", amount: 12_000, rate: 1 },
        payer: NEW_ME,
        sharers: [NEW_ME],
        day: null,
      },
      {
        text: "어묵",
        money: { currency: "JPY", amount: 500, rate: 9 },
        payer: NEW_ME,
        sharers: [NEW_ME],
        day: null,
      },
    ]);
    expect(readExpenses(fresh(importOf(doc, 3)))[0]?.day).toBe(3);
  });

  it("지운 핀의 표와 댓글은 옮기지 않는다", () => {
    const { doc, gamcheon } = demoDoc();
    deletePin(doc, gamcheon, { participantId: ME, origin });
    const copy = fresh(importOf(doc));
    expect(readVotes(copy).size).toBe(0);
    expect(readComments(copy).size).toBe(0);
    expect(tripMaps(copy).deletedPins.size).toBe(0);
  });

  it("견본 문서는 읽기만 한다", () => {
    const { doc } = demoDoc();
    const before = json(doc);
    importOf(doc);
    expect(json(doc)).toEqual(before);
  });

  it("나의 견본 id가 비면 던진다", () => {
    const { doc } = demoDoc();
    expect(() =>
      buildDemoImport(doc, {
        sourceDays: 3,
        dayCount: 3,
        participantId: NEW_ME,
        sourceMe: "",
        placeOf: () => null,
        nameOf: () => null,
      }),
    ).toThrow(RangeError);
  });

  it("옮길 내 표, 내 댓글, 가계부 줄을 센다", () => {
    const { doc } = demoDoc();
    expect(countDemoImport(doc, ME, 3)).toEqual({
      votes: 1,
      comments: 1,
      expenses: 2,
      overflowExpenses: 0,
    });
    // 택시는 Day 3에 적었다.
    expect(countDemoImport(doc, ME, 2).overflowExpenses).toBe(1);
  });
});

describe("두 창에서 넣기", () => {
  it("두 창이 같은 바이트를 동시에 넣고 각자 고쳐도 한 번만 들어가고 같은 문서가 된다", () => {
    const { doc } = demoDoc();
    const update = importOf(doc);
    const a = new Y.Doc();
    const b = new Y.Doc();
    applyTripCopy(a, update);
    applyTripCopy(b, update);
    const gamcheonA = pinByName(a, "감천문화마을").id;
    // a는 친구가 표를 더하고, b는 내 댓글을 하나 더 쓴다.
    vote(a, gamcheonA, "p-friend", origin, () => 9500);
    addComment(b, pinByName(b, "감천문화마을").id, "사진 찍어요", {
      participantId: NEW_ME,
      now: () => 9600,
    });
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));

    expect(json(a)).toEqual(json(b));
    expect(readPins(a)).toHaveLength(4);
    expect(readExpenses(a)).toHaveLength(2);
    expect(readPacking(a)).toHaveLength(4);
    expect(
      readVotes(a)
        .get(gamcheonA)
        ?.map((voter) => voter.participantId),
    ).toEqual([NEW_ME, "p-friend"]);
    expect(
      readComments(a)
        .get(gamcheonA)
        ?.map((comment) => comment.text),
    ).toEqual([`@민지(견본) 같이 가요 ${mentionToken(NEW_ME)}`, "사진 찍어요"]);
  });

  it("넣은 뒤 취소한 표, 푼 체크, 바꾼 맡은 사람은 같은 바이트를 늦게 다시 넣어도 그대로다", () => {
    const { doc } = demoDoc();
    const update = importOf(doc);
    const a = fresh(update);
    const b = new Y.Doc();
    const pinId = pinByName(a, "감천문화마을").id;
    const [, mat, idCard] = readPacking(a);
    unvote(a, pinId, NEW_ME, origin);
    setPacked(a, mat?.id ?? "", false, { participantId: NEW_ME, origin });
    setPacked(a, idCard?.id ?? "", false, { participantId: NEW_ME, origin });
    setPackingAssignee(a, mat?.id ?? "", "p-friend", origin);
    // 서버 상태를 먼저 받은 창과 바이트를 늦게 넣은 창
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    applyTripCopy(b, update);
    applyTripCopy(a, update);

    expect(json(a)).toEqual(json(b));
    expect(readVotes(a).get(pinId)).toBeUndefined();
    expect(
      readPacking(a).map(({ assignee, packed, packedBy }) => ({
        assignee,
        packed,
        packedBy,
      })),
    ).toEqual([
      { assignee: null, packed: null, packedBy: [] },
      { assignee: "p-friend", packed: null, packedBy: [] },
      { assignee: EACH, packed: null, packedBy: [] },
      { assignee: null, packed: null, packedBy: [] },
    ]);
  });

  it("넣은 뒤 지운 댓글과 가계부 줄은 같은 바이트를 다시 넣어도 돌아오지 않는다", () => {
    const { doc } = demoDoc();
    const update = importOf(doc);
    const a = fresh(update);
    const b = fresh(update);
    const pinId = pinByName(a, "감천문화마을").id;
    const comment = readComments(a).get(pinId)?.[0];
    const taxi = readExpenses(a)[0];
    deleteComment(a, pinId, comment?.id ?? "", origin);
    deleteExpense(a, taxi?.id ?? "", origin);
    // 다른 창이 늦게 다시 넣는다.
    applyTripCopy(b, update);
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    applyTripCopy(a, update);

    expect(json(a)).toEqual(json(b));
    expect(readComments(a).get(pinId)).toBeUndefined();
    expect(readExpenses(a).map((expense) => expense.text)).toEqual(["어묵"]);
  });
});

describe("견본 담기", () => {
  it("담은 바이트로 연 문서는 견본과 같다", () => {
    const { doc } = demoDoc();
    const opened = openTripSnapshot(snapshotTripDoc(doc));
    expect(json(opened)).toEqual(json(doc));
  });

  it("깨진 바이트는 던진다", () => {
    expect(() => openTripSnapshot(new Uint8Array([1, 2, 3, 4, 5]))).toThrow();
  });
});
