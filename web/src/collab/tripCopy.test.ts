import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { setBudget } from "./budget";
import { addComment } from "./comments";
import { addExpense, readExpenses } from "./expenses";
import { legTimeKey, readLegTimes, setLegTime } from "./legTimes";
import { confirmLodging, readLodging } from "./lodging";
import {
  addPackingItem,
  EACH,
  readPacking,
  setPacked,
  setPackingAssignee,
} from "./packing";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  readPins,
  renamePin,
  setPinMemo,
  setPinPrice,
} from "./pins";
import { confirmPin, moveStop, readRoute } from "./route";
import { readSavedTemplates, saveTemplate } from "./savedTemplates";
import {
  readDayStarts,
  setDayStart,
  setPinArriveAt,
  setPinStay,
} from "./schedule";
import { chooseForSlot, createSlot, readTripPins, setSlotPick } from "./slots";
import { tripMaps } from "./tripDoc";
import {
  applyTripCopy,
  buildTripCopy,
  summarizeTripCopy,
  TRIP_COPY_ORIGIN,
} from "./tripCopy";
import { createTripUndo } from "./undo";
import { vote } from "./votes";

const origin = Symbol("test");
const ME = "p-owner";
const FRIEND = "p-friend";
const NEW_ME = "p-new";

function counter(prefix: string) {
  let n = 0;
  return () => `${prefix}-${String(++n).padStart(3, "0")}`;
}

/** 3일짜리 여행. 장소, 동선, 숙소, 자리, 준비물, 표, 댓글, 가계부가 다 있다 */
function sourceTrip() {
  const doc = new Y.Doc();
  const newId = counter("src");
  const at = (t: number) => () => t;
  const ctx = { participantId: ME, origin, newId, now: at(1000) };
  const market = createKakaoPin(
    doc,
    { placeId: "11", query: "부산 국제시장", category: "sight", name: "시장" },
    ctx,
  );
  const cafe = createDroppedPin(
    doc,
    {
      position: { lat: 35.1, lng: 129.04 },
      category: "cafe",
      sourceUrl: "https://example.com/cafe",
    },
    { ...ctx, now: at(2000) },
  );
  const tower = createKakaoPin(
    doc,
    { placeId: "12", query: "부산타워", category: "sight" },
    { ...ctx, now: at(3000) },
  );
  const candidate = createKakaoPin(
    doc,
    { placeId: "13", query: "해운대 밥집", category: "food" },
    { ...ctx, now: at(4000) },
  );
  const hotel = createKakaoPin(
    doc,
    { placeId: "14", query: "부산 호텔", category: "lodging" },
    { ...ctx, now: at(5000) },
  );
  confirmPin(doc, market, 1, ctx);
  confirmPin(doc, cafe, 1, ctx);
  confirmPin(doc, tower, 3, ctx);
  setPinMemo(doc, market, "오전에 간다", origin);
  setPinStay(doc, market, 90, origin);
  setPinArriveAt(doc, market, 600, origin);
  setPinPrice(doc, hotel, 120_000, origin);
  confirmLodging(doc, hotel, [1, 2], { participantId: ME, origin });
  setDayStart(doc, 1, 540, origin);
  setDayStart(doc, 3, 480, origin);
  const slot = createSlot(
    doc,
    { title: "저녁 밥집", day: 2, category: "food" },
    { ...ctx, now: at(6000) },
  );
  setSlotPick(doc, slot, candidate, true, origin, at(7000));
  chooseForSlot(doc, slot, candidate, { participantId: FRIEND, origin });
  vote(doc, candidate, FRIEND, origin);
  addComment(doc, market, "좋아요", { participantId: FRIEND });
  addExpense(
    doc,
    {
      text: "택시",
      money: { currency: "JPY", amount: 1_200, rate: 9 },
      payer: ME,
      sharers: [ME, FRIEND],
      day: 1,
      category: "transport",
    },
    { origin },
  );
  setBudget(doc, { amount: 500_000, per: "person" }, origin);
  const sunscreen = addPackingItem(
    doc,
    { text: "선크림", each: false },
    { origin, newId },
  ) as string;
  const charger = addPackingItem(
    doc,
    { text: "충전기", each: true, group: "전자기기", count: 2 },
    { origin, newId },
  ) as string;
  const passport = addPackingItem(
    doc,
    { text: "여권", each: false, group: "전자기기" },
    { origin, newId },
  ) as string;
  setPackingAssignee(doc, passport, FRIEND, origin);
  setPacked(doc, sunscreen, true, { participantId: ME, origin });
  setPacked(doc, charger, true, { participantId: ME, origin });
  saveTemplate(
    doc,
    {
      name: "맛집 메뉴",
      category: "food",
      blocks: [{ type: "heading", content: "먹을 것" }],
    },
    { participantId: FRIEND, newId, now: at(8000) },
  );
  saveTemplate(
    doc,
    { name: "숙소", category: "lodging", blocks: [{ type: "paragraph" }] },
    { participantId: ME, newId, now: at(8500) },
  );
  return { doc, market, cafe, tower, candidate, hotel, slot };
}

function copyOf(source: Y.Doc, dayCount: number, prefix = "new") {
  return buildTripCopy(source, {
    sourceDays: 3,
    dayCount,
    participantId: NEW_ME,
    now: () => 9000,
    newId: counter(prefix),
  });
}

function fresh(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  applyTripCopy(doc, update);
  return doc;
}

function snapshot(doc: Y.Doc) {
  return Object.fromEntries(
    Object.entries(tripMaps(doc)).map(
      ([name, map]: [string, Y.Map<unknown>]) => [name, map.toJSON()],
    ),
  );
}

function byName(doc: Y.Doc) {
  return new Map(
    readPins(doc).map((pin) => [
      pin.slot?.title ??
        pin.name ??
        (pin.kind === "kakao" ? pin.kakao.query : "직접"),
      pin,
    ]),
  );
}

describe("buildTripCopy", () => {
  it("장소, 동선, 숙소, 자리, 시각, 준비물 글을 옮긴다", () => {
    const { doc: source } = sourceTrip();
    const copy = fresh(copyOf(source, 3));
    const pins = byName(copy);

    expect(readPins(copy)).toHaveLength(6);
    const market = pins.get("시장");
    expect(market).toMatchObject({
      kind: "kakao",
      kakao: { placeId: "11", query: "부산 국제시장" },
      category: "sight",
      memo: "오전에 간다",
      stayMinutes: 90,
      arriveAt: 600,
      createdBy: NEW_ME,
      createdAt: 1000,
      confirmed: { by: NEW_ME, at: 9000 },
    });
    const cafe = pins.get("직접");
    expect(cafe).toMatchObject({
      kind: "dropped",
      position: { lat: 35.1, lng: 129.04 },
      sourceUrl: "https://example.com/cafe",
    });
    const hotel = pins.get("부산 호텔");
    expect(hotel).toMatchObject({
      category: "lodging",
      pricePerNight: 120_000,
    });
    expect(hotel?.confirmed).toBeUndefined();
    expect(pins.get("해운대 밥집")?.confirmed).toBeUndefined();

    const route = readRoute(copy, 3);
    expect(route.days.get(1)).toEqual([market?.id, cafe?.id]);
    expect(route.days.get(2)).toEqual([pins.get("저녁 밥집")?.id]);
    expect(route.days.get(3)).toEqual([pins.get("부산타워")?.id]);

    const lodging = readLodging(copy, 3);
    expect([...lodging.nights]).toEqual([
      [1, { pinId: hotel?.id, by: NEW_ME, at: 9000 }],
      [2, { pinId: hotel?.id, by: NEW_ME, at: 9000 }],
    ]);
    expect([...readDayStarts(copy, 3)]).toEqual([
      [1, 540],
      [3, 480],
    ]);

    const slot = readTripPins(copy).find((pin) => pin.slot);
    expect(slot?.slot).toMatchObject({
      title: "저녁 밥집",
      choice: { pinId: pins.get("해운대 밥집")?.id, by: NEW_ME, at: 9000 },
      picks: [pins.get("해운대 밥집")?.id],
    });

    // 묶음, 묶음 안의 순서, 개수도 옮긴다(결정 0098)
    expect(readPacking(copy)).toEqual([
      {
        id: expect.any(String) as string,
        text: "충전기",
        group: "전자기기",
        count: 2,
        assignee: EACH,
        packed: null,
        packedBy: [],
      },
      {
        id: expect.any(String) as string,
        text: "여권",
        group: "전자기기",
        count: 1,
        assignee: null,
        packed: null,
        packedBy: [],
      },
      {
        id: expect.any(String) as string,
        text: "선크림",
        group: null,
        count: 1,
        assignee: null,
        packed: null,
        packedBy: [],
      },
    ]);
  });

  it("저장한 틀을 새 id로 옮기고, 저장한 사람은 복사한 사람이 된다", () => {
    const { doc: source } = sourceTrip();
    const copy = fresh(copyOf(source, 3));
    const before = readSavedTemplates(source);
    const after = readSavedTemplates(copy);
    expect(
      after.map(({ name, category, blocks, by, at }) => ({
        name,
        category,
        blocks,
        by,
        at,
      })),
    ).toEqual([
      {
        name: "숙소",
        category: "lodging",
        blocks: [{ type: "paragraph" }],
        by: NEW_ME,
        at: 8500,
      },
      {
        name: "맛집 메뉴",
        category: "food",
        blocks: [{ type: "heading", content: "먹을 것" }],
        by: NEW_ME,
        at: 8000,
      },
    ]);
    const oldIds = new Set(before.map((t) => t.id));
    expect(after.some((t) => oldIds.has(t.id))).toBe(false);
  });

  it("표, 댓글, 가계부, 체크, 맡은 사람, 옛 핀 id를 옮기지 않는다", () => {
    const { doc: source, market } = sourceTrip();
    const copy = fresh(copyOf(source, 3));
    const maps = tripMaps(copy);
    expect(maps.votes.size).toBe(0);
    expect(maps.comments.size).toBe(0);
    expect(maps.packingChecks.size).toBe(0);
    expect(readExpenses(copy)).toEqual([]);
    expect(maps.expenseAmounts.size).toBe(0);
    expect(maps.expenseCategories.size).toBe(0);
    expect(maps.ledger.size).toBe(0);
    expect([...maps.packingAssignees.values()]).toEqual([EACH]);
    expect(maps.pins.has(market)).toBe(false);
    // 옛 사람 id는 어디에도 남지 않는다.
    expect(JSON.stringify(snapshot(copy))).not.toContain(ME);
    expect(JSON.stringify(snapshot(copy))).not.toContain(FRIEND);
  });

  it("카카오 핀에 위치나 찾은 이름을 넣지 않는다", () => {
    const { doc: source, tower } = sourceTrip();
    const copy = fresh(copyOf(source, 3));
    const copied = byName(copy).get("부산타워");
    expect(copied?.id).not.toBe(tower);
    const map = tripMaps(copy).pins.get(copied?.id ?? "") as Y.Map<unknown>;
    expect(map.has("position")).toBe(false);
    expect(map.has("name")).toBe(false);
  });

  it("해외 장소 핀은 위치, 이름, OpenStreetMap id를 옮긴다(결정 0088)", () => {
    const source = new Y.Doc();
    createDroppedPin(
      source,
      {
        position: { lat: 34.6873, lng: 135.5259 },
        osm: "way/1",
        name: "Osaka Castle",
      },
      { participantId: ME, origin, newId: counter("src"), now: () => 1000 },
    );
    const copied = byName(fresh(copyOf(source, 3))).get("Osaka Castle");
    expect(copied).toMatchObject({
      kind: "dropped",
      position: { lat: 34.6873, lng: 135.5259 },
      osm: "way/1",
      createdBy: NEW_ME,
    });
  });

  it("기간이 짧으면 넘치는 Day의 장소는 Day 없는 확정 장소가 되고 넘치는 밤과 시작 시각은 빠진다", () => {
    const { doc: source } = sourceTrip();
    const copy = fresh(copyOf(source, 2));
    const pins = byName(copy);
    const route = readRoute(copy, 2);
    expect(route.days.get(3)).toBeUndefined();
    expect(route.unscheduled).toEqual([pins.get("부산타워")?.id]);
    expect(pins.get("부산타워")?.confirmed).toEqual({ by: NEW_ME, at: 9000 });
    // 기간을 다시 늘려도 돌아오지 않는다. 항목을 쓰지 않았다.
    expect(readRoute(copy, 3).days.get(3)).toBeUndefined();
    expect([...readLodging(copy, 3).nights.keys()]).toEqual([1]);
    expect([...readDayStarts(copy, 3)]).toEqual([[1, 540]]);
  });

  it("기간이 길면 남는 Day는 비어 있다", () => {
    const { doc: source } = sourceTrip();
    const copy = fresh(copyOf(source, 5));
    const route = readRoute(copy, 5);
    expect([...route.days.keys()]).toEqual([1, 2, 3]);
    expect([...readLodging(copy, 5).nights.keys()]).toEqual([1, 2]);
  });

  it("같은 키가 겹친 동선도 순서를 지키고 키를 새로 짓는다", () => {
    const { doc: source, market, cafe } = sourceTrip();
    const { stops } = tripMaps(source);
    stops.set(market, { day: 1, order: "a0" });
    stops.set(cafe, { day: 1, order: "a0" });
    const before = readRoute(source, 3).days.get(1);
    const copy = fresh(copyOf(source, 3));
    const after = readRoute(copy, 3).days.get(1) ?? [];
    const names = (doc: Y.Doc, ids: readonly string[]) =>
      ids.map((id) => readPins(doc).find((p) => p.id === id)?.name ?? "직접");
    expect(names(copy, after)).toEqual(names(source, before ?? []));
    const orders = after.map(
      (id) => (tripMaps(copy).stops.get(id) as { order: string }).order,
    );
    expect(new Set(orders).size).toBe(orders.length);
  });

  it("지운 핀을 가리키는 숙소, 자리 후보, 정한 장소는 옮기지 않는다", () => {
    const { doc: source, hotel, candidate } = sourceTrip();
    deletePin(source, hotel, { participantId: ME, origin });
    deletePin(source, candidate, { participantId: ME, origin });
    // 지우는 동안 남이 넣은 고아 항목
    tripMaps(source).lodging.set("1", { pinId: hotel, by: ME, at: 1 });
    const copy = fresh(copyOf(source, 3));
    expect(readLodging(copy, 3).nights.size).toBe(0);
    expect(tripMaps(copy).lodging.size).toBe(0);
    expect(tripMaps(copy).slotPicks.size).toBe(0);
    const slot = readPins(copy).find((pin) => pin.slot);
    expect(slot?.slot?.choice).toBeNull();
  });

  it("사람이 적은 구간 시간은 새 핀 id로 옮긴다. 지운 핀이 낀 구간은 옮기지 않는다(결정 0104)", () => {
    const { doc: source, market, cafe, tower } = sourceTrip();
    setLegTime(source, market, cafe, { minutes: 20, mode: "taxi" }, origin);
    setLegTime(source, cafe, tower, { minutes: 5, mode: null }, origin);
    deletePin(source, tower, { participantId: ME, origin });
    const copy = fresh(copyOf(source, 3));
    const names = byName(copy);
    const id = (name: string) => names.get(name)!.id;
    expect([...readLegTimes(copy)]).toEqual([
      [legTimeKey(id("시장"), id("직접")), { minutes: 20, mode: "taxi" }],
    ]);
  });

  it("빈 여행은 빈 복사본이다", () => {
    const copy = fresh(copyOf(new Y.Doc(), 3));
    expect(readPins(copy)).toEqual([]);
    expect(readPacking(copy)).toEqual([]);
  });

  it("지금 여행 문서는 고치지 않는다", () => {
    const { doc: source } = sourceTrip();
    const before = Y.encodeStateVector(source);
    copyOf(source, 2);
    expect(Y.encodeStateVector(source)).toEqual(before);
  });

  it("Day 수와 참여자 id가 틀리면 던진다", () => {
    const source = new Y.Doc();
    const base = { sourceDays: 3, dayCount: 3, participantId: NEW_ME };
    expect(() => buildTripCopy(source, { ...base, dayCount: 0 })).toThrow(
      RangeError,
    );
    expect(() => buildTripCopy(source, { ...base, sourceDays: 1.5 })).toThrow(
      RangeError,
    );
    expect(() => buildTripCopy(source, { ...base, participantId: "" })).toThrow(
      RangeError,
    );
  });
});

describe("applyTripCopy", () => {
  it("둘이 동시에 새 여행을 열어 같은 복사본을 넣어도 한 번만 들어간다", () => {
    const { doc: source } = sourceTrip();
    const update = copyOf(source, 3);
    const a = new Y.Doc();
    const b = new Y.Doc();

    // 끊긴 채 각자 넣고, 한 사람은 바로 핀 하나를 더 넣는다.
    applyTripCopy(a, update);
    applyTripCopy(b, update);
    createDroppedPin(
      b,
      { position: { lat: 35, lng: 129 } },
      { participantId: NEW_ME, origin, newId: () => "b-extra" },
    );

    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));

    expect(readPins(a)).toHaveLength(7);
    expect(readPacking(a)).toHaveLength(3);
    expect(readRoute(a, 3).days.get(1)).toHaveLength(2);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("같은 복사본을 다시 넣어도 지운 것이 되살아나지 않는다", () => {
    const { doc: source } = sourceTrip();
    const update = copyOf(source, 3);
    const a = new Y.Doc();
    const b = new Y.Doc();
    applyTripCopy(a, update);
    const market = byName(a).get("시장")?.id as string;
    deletePin(a, market, { participantId: ME, origin });

    // 다른 기기가 늦게 같은 복사본을 넣고 합친다.
    applyTripCopy(b, update);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    applyTripCopy(a, update);

    expect(readPins(a)).toHaveLength(5);
    expect(tripMaps(a).pins.has(market)).toBe(false);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("같은 복사본을 늦게 넣어도 그사이 고친 이름과 동선이 옛 값으로 돌아가지 않는다", () => {
    const { doc: source } = sourceTrip();
    const update = copyOf(source, 3);
    const a = new Y.Doc();
    const b = new Y.Doc();
    applyTripCopy(a, update);
    const market = byName(a).get("시장")?.id as string;
    renamePin(a, market, "국제시장 먹자골목", origin);
    moveStop(a, market, 2, null, null, origin);

    // 다른 기기가 먼저 같은 복사본을 넣고, 그다음 고친 내용을 받는다.
    applyTripCopy(b, update);
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    applyTripCopy(a, update);
    applyTripCopy(b, update);

    for (const doc of [a, b]) {
      expect(readPins(doc).find((p) => p.id === market)?.name).toBe(
        "국제시장 먹자골목",
      );
      expect(readRoute(doc, 3).days.get(2)).toContain(market);
    }
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("복사본을 두 번 지으면 핀이 두 번 들어간다. 그래서 지은 바이트를 다시 쓴다", () => {
    const { doc: source } = sourceTrip();
    const a = new Y.Doc();
    applyTripCopy(a, copyOf(source, 3, "first"));
    applyTripCopy(a, copyOf(source, 3, "second"));
    expect(readPins(a)).toHaveLength(12);
  });

  it("되돌리기에 담기지 않는다", () => {
    const { doc: source } = sourceTrip();
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    let seen: unknown = null;
    doc.on("afterTransaction", (tr: Y.Transaction) => {
      seen = tr.origin;
    });
    applyTripCopy(doc, copyOf(source, 3));
    expect(seen).toBe(TRIP_COPY_ORIGIN);
    expect(undo.canUndo()).toBe(false);
    expect(undo.undo()).toBe(false);
    expect(readPins(doc)).toHaveLength(6);
    undo.destroy();
  });

  it("깨진 바이트는 던진다", () => {
    expect(() =>
      applyTripCopy(new Y.Doc(), new Uint8Array([1, 2, 3])),
    ).toThrow();
  });
});

describe("summarizeTripCopy", () => {
  it("넣는 수와 새 기간 밖으로 빠지는 것을 센다", () => {
    const { doc: source } = sourceTrip();
    expect(summarizeTripCopy(source, 3, 3)).toEqual({
      pins: 6,
      packing: 3,
      templates: 2,
      overflowDays: [],
      overflowStops: 0,
      overflowNights: [],
    });
    expect(summarizeTripCopy(source, 3, 1)).toEqual({
      pins: 6,
      packing: 3,
      templates: 2,
      overflowDays: [2, 3],
      overflowStops: 2,
      overflowNights: [1, 2],
    });
  });
});
