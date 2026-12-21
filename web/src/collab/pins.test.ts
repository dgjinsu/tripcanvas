import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  findPinsByOsmId,
  findPinsByPlaceId,
  isOsmId,
  movePin,
  pinPlaceKey,
  observePins,
  readPin,
  readPins,
  renamePin,
  setPinCategory,
  setPinMemo,
  setPinPrice,
  PRICE_MAX,
  type PinWriteContext,
} from "./pins";
import { tripMaps } from "./tripDoc";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const BUSAN = { lat: 35.1796, lng: 129.0756 };
const JEJU = { lat: 33.4996, lng: 126.5312 };

const ORIGIN = Symbol("test");

function ctx(overrides: Partial<PinWriteContext> = {}): PinWriteContext {
  return { participantId: "u1", origin: ORIGIN, now: () => 1000, ...overrides };
}

/** 서로 못 본 변경을 양쪽으로 합친다. */
function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

/** 먼저 a에서 만든 것을 b도 받은 상태로 시작한다. */
function twoDocs(setup: (doc: Y.Doc) => void): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  setup(a);
  sync(a, b);
  return [a, b];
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

function expectSameDocs(a: Y.Doc, b: Y.Doc): void {
  expect(snapshot(a)).toEqual(snapshot(b));
}

describe("핀 만들기", () => {
  it("카카오 핀은 장소 id와 검색어만 저장하고 위치가 없다", () => {
    const doc = new Y.Doc();
    const id = createKakaoPin(
      doc,
      { placeId: "8217532", query: "  해운대 암소갈비  " },
      ctx({ newId: () => "p1" }),
    );

    expect(id).toBe("p1");
    expect(tripMaps(doc).pins.toJSON()).toEqual({
      p1: {
        kakao: { placeId: "8217532", query: "해운대 암소갈비" },
        category: "other",
        createdBy: "u1",
        createdAt: 1000,
      },
    });
    expect(readPin(doc, "p1")).toEqual({
      id: "p1",
      kind: "kakao",
      kakao: { placeId: "8217532", query: "해운대 암소갈비" },
      category: "other",
      createdBy: "u1",
      createdAt: 1000,
    });
  });

  it("직접 핀은 찍은 위치를 lat, lng만 담아 저장한다", () => {
    const doc = new Y.Doc();
    const position = { ...SEOUL, extra: "버린다" };
    const id = createDroppedPin(
      doc,
      { position, category: "food", name: " 시청 앞 " },
      ctx(),
    );

    expect(readPin(doc, id)).toEqual({
      id,
      kind: "dropped",
      position: SEOUL,
      name: "시청 앞",
      category: "food",
      createdBy: "u1",
      createdAt: 1000,
    });
    expect(tripMaps(doc).pins.get(id)).toBeInstanceOf(Y.Map);
  });

  it("id를 주지 않으면 UUID로 짓는다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(doc, { position: SEOUL }, ctx());
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("빈 이름은 키를 만들지 않는다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(doc, { position: SEOUL, name: "   " }, ctx());
    expect(tripMaps(doc).pins.get(id)).toBeInstanceOf(Y.Map);
    expect((tripMaps(doc).pins.get(id) as Y.Map<unknown>).has("name")).toBe(
      false,
    );
  });

  it("만들기 하나는 트랜잭션 하나다", () => {
    const doc = new Y.Doc();
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));
    createKakaoPin(doc, { placeId: "1", query: "광안리" }, ctx());
    expect(origins).toEqual([ORIGIN]);
  });

  it("이미 있는 id로는 만들지 않는다", () => {
    const doc = new Y.Doc();
    createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "p1" }));
    expect(() =>
      createDroppedPin(doc, { position: BUSAN }, ctx({ newId: () => "p1" })),
    ).toThrow("이미 있는 핀 id");
    expect(readPin(doc, "p1")).toMatchObject({ position: SEOUL });
  });

  it("두 사람이 같은 장소를 동시에 넣으면 핀이 둘 생기고 둘 다 찾는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    createKakaoPin(
      a,
      { placeId: "42", query: "광안리" },
      ctx({ newId: () => "pa" }),
    );
    createKakaoPin(
      b,
      { placeId: "42", query: "광안리 해변" },
      ctx({ participantId: "u2", newId: () => "pb" }),
    );
    sync(a, b);

    expect(findPinsByPlaceId(a, "42").map((pin) => pin.id)).toEqual([
      "pa",
      "pb",
    ]);
    expect(findPinsByPlaceId(a, "43")).toEqual([]);
    expectSameDocs(a, b);
  });
});

describe("핀 고치기", () => {
  const setup = (doc: Y.Doc) => {
    createDroppedPin(
      doc,
      { position: SEOUL, name: "처음" },
      ctx({ newId: () => "p1" }),
    );
    createKakaoPin(
      doc,
      { placeId: "42", query: "광안리" },
      ctx({ newId: () => "k1" }),
    );
  };

  it("이름, 메모, 카테고리를 고친다. 빈 글은 키를 지운다", () => {
    const doc = new Y.Doc();
    setup(doc);

    expect(renamePin(doc, "p1", "  새 이름 ", ORIGIN)).toBe(true);
    expect(setPinMemo(doc, "p1", "주차 됨", ORIGIN)).toBe(true);
    expect(setPinCategory(doc, "p1", "cafe", ORIGIN)).toBe(true);
    expect(readPin(doc, "p1")).toMatchObject({
      name: "새 이름",
      memo: "주차 됨",
      category: "cafe",
    });

    renamePin(doc, "p1", "  ", ORIGIN);
    setPinMemo(doc, "p1", "", ORIGIN);
    const map = tripMaps(doc).pins.get("p1") as Y.Map<unknown>;
    expect(map.has("name")).toBe(false);
    expect(map.has("memo")).toBe(false);
    expect(readPin(doc, "p1")).not.toHaveProperty("name");
  });

  it("값이 같으면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    setup(doc);
    const update = vi.fn();
    doc.on("update", update);

    expect(renamePin(doc, "p1", "처음", ORIGIN)).toBe(true);
    expect(setPinMemo(doc, "p1", "", ORIGIN)).toBe(true);
    expect(setPinCategory(doc, "p1", "other", ORIGIN)).toBe(true);
    expect(movePin(doc, "p1", { ...SEOUL }, ORIGIN)).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it("직접 핀을 옮긴다", () => {
    const doc = new Y.Doc();
    setup(doc);
    expect(movePin(doc, "p1", BUSAN, ORIGIN)).toBe(true);
    expect(readPin(doc, "p1")).toMatchObject({ position: BUSAN });
  });

  it("카카오 핀은 옮기지 않는다", () => {
    const doc = new Y.Doc();
    setup(doc);
    expect(movePin(doc, "k1", BUSAN, ORIGIN)).toBe(false);
    expect(
      (tripMaps(doc).pins.get("k1") as Y.Map<unknown>).has("position"),
    ).toBe(false);
  });

  it("없는 핀을 고치면 아무것도 쓰지 않고 false다", () => {
    const doc = new Y.Doc();
    setup(doc);
    const update = vi.fn();
    doc.on("update", update);

    expect(renamePin(doc, "nope", "이름", ORIGIN)).toBe(false);
    expect(setPinMemo(doc, "nope", "메모", ORIGIN)).toBe(false);
    expect(setPinCategory(doc, "nope", "food", ORIGIN)).toBe(false);
    expect(movePin(doc, "nope", BUSAN, ORIGIN)).toBe(false);
    expect(
      deletePin(doc, "nope", { participantId: "u1", origin: ORIGIN }),
    ).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(tripMaps(doc).pins.has("nope")).toBe(false);
  });
});

describe("입력 검사", () => {
  it("쓰는 함수는 잘못된 값을 던지고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "p1" }));
    const update = vi.fn();
    doc.on("update", update);
    const long = "가".repeat(101);

    expect(() =>
      createDroppedPin(doc, { position: { lat: 91, lng: 0 } }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createDroppedPin(doc, { position: { lat: 0, lng: -180.1 } }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createDroppedPin(doc, { position: { lat: NaN, lng: 0 } }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createDroppedPin(
        doc,
        { position: SEOUL, category: "bar" as never },
        ctx(),
      ),
    ).toThrow(RangeError);
    expect(() =>
      createDroppedPin(doc, { position: SEOUL, name: long }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createKakaoPin(doc, { placeId: " ", query: "광안리" }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createKakaoPin(doc, { placeId: "1", query: "   " }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createKakaoPin(doc, { placeId: "1", query: long }, ctx()),
    ).toThrow(RangeError);
    expect(() =>
      createDroppedPin(doc, { position: SEOUL }, ctx({ participantId: "" })),
    ).toThrow(RangeError);
    expect(() => renamePin(doc, "p1", long, ORIGIN)).toThrow(RangeError);
    expect(() => setPinMemo(doc, "p1", long, ORIGIN)).toThrow(RangeError);
    expect(() => setPinCategory(doc, "p1", "bar" as never, ORIGIN)).toThrow(
      RangeError,
    );
    expect(() => movePin(doc, "p1", { lat: 0, lng: 181 }, ORIGIN)).toThrow(
      RangeError,
    );

    expect(update).not.toHaveBeenCalled();
  });

  it("100자는 받는다. 길이는 앞뒤 공백을 지우고 센다", () => {
    const doc = new Y.Doc();
    const name = "가".repeat(100);
    const id = createDroppedPin(
      doc,
      { position: { lat: -90, lng: 180 }, name: `  ${name}  ` },
      ctx(),
    );
    expect(readPin(doc, id)).toMatchObject({
      name,
      position: { lat: -90, lng: 180 },
    });
  });

  it("pins의 Y.Map은 모두 핀으로 읽는다. 위치가 없거나 틀리면 position이 null이다", () => {
    const doc = new Y.Doc();
    const pins = tripMaps(doc).pins;
    const good = { category: "food", createdBy: "u1", createdAt: 1 };
    doc.transact(() => {
      pins.set("ok", new Y.Map(Object.entries({ ...good, position: SEOUL })));
      pins.set(
        "odd-category",
        new Y.Map(
          Object.entries({ ...good, category: "bar", position: SEOUL }),
        ),
      );
      pins.set(
        "lat-out",
        new Y.Map(Object.entries({ ...good, position: { lat: 100, lng: 0 } })),
      );
      pins.set(
        "lat-string",
        new Y.Map(
          Object.entries({ ...good, position: { lat: "37", lng: 127 } }),
        ),
      );
      pins.set("no-link", new Y.Map(Object.entries(good)));
      pins.set(
        "bad-kakao",
        new Y.Map(
          Object.entries({
            ...good,
            kakao: { placeId: "", query: "x" },
            position: SEOUL,
          }),
        ),
      );
      pins.set(
        "no-creator",
        new Y.Map(
          Object.entries({ category: "food", createdAt: 1, position: SEOUL }),
        ),
      );
      pins.set(
        "no-time",
        new Y.Map(
          Object.entries({ category: "food", createdBy: "u1", createdAt: "1" }),
        ),
      );
      pins.set("not-a-map", { ...good, position: SEOUL });
    });

    expect(
      readPins(doc).map((pin) => [
        pin.id,
        pin.kind,
        pin.kind === "dropped" ? pin.position : pin.kakao,
      ]),
    ).toEqual([
      ["no-time", "dropped", null],
      ["bad-kakao", "dropped", null],
      ["lat-out", "dropped", null],
      ["lat-string", "dropped", null],
      ["no-creator", "dropped", SEOUL],
      ["no-link", "dropped", null],
      ["odd-category", "dropped", SEOUL],
      ["ok", "dropped", SEOUL],
    ]);
    expect(readPin(doc, "odd-category")).toMatchObject({ category: "other" });
    expect(readPin(doc, "no-creator")).toMatchObject({
      createdBy: null,
      createdAt: 1,
    });
    expect(readPin(doc, "no-time")).toMatchObject({
      createdBy: "u1",
      createdAt: null,
    });
    // Y.Map이 아닌 값은 핀이 아니다. 이 id를 가리키는 항목은 고아다.
    expect(readPin(doc, "not-a-map")).toBeNull();
    expect(readPin(doc, "missing")).toBeNull();
  });

  it("목록은 만든 시각, 그다음 id 순서다", () => {
    const doc = new Y.Doc();
    createDroppedPin(
      doc,
      { position: SEOUL },
      ctx({ now: () => 2, newId: () => "b" }),
    );
    createDroppedPin(
      doc,
      { position: SEOUL },
      ctx({ now: () => 2, newId: () => "a" }),
    );
    createDroppedPin(
      doc,
      { position: SEOUL },
      ctx({ now: () => 1, newId: () => "z" }),
    );
    expect(readPins(doc).map((pin) => pin.id)).toEqual(["z", "a", "b"]);
  });

  it("createdAt이 없으면 음수 시각보다도 앞에 둔다", () => {
    const doc = new Y.Doc();
    const pins = tripMaps(doc).pins;
    doc.transact(() => {
      pins.set("neg", new Y.Map<unknown>([["createdAt", -5]]));
      pins.set("nul-b", new Y.Map<unknown>([]));
      pins.set("nul-a", new Y.Map<unknown>([]));
    });
    expect(readPins(doc).map((pin) => pin.id)).toEqual([
      "nul-a",
      "nul-b",
      "neg",
    ]);
  });
});

describe("위치 없는 직접 핀", () => {
  /** 지우기를 되돌린 뒤처럼 위치가 빠진 직접 핀을 넣는다. */
  const setup = (doc: Y.Doc) => {
    const { pins, votes, stops } = tripMaps(doc);
    doc.transact(() => {
      pins.set(
        "p1",
        new Y.Map<unknown>([
          ["name", "위치 없음"],
          ["category", "food"],
          ["createdBy", "u1"],
          ["createdAt", 1],
        ]),
      );
      pins.set(
        "k1",
        new Y.Map<unknown>([
          ["kakao", { placeId: 42 }],
          ["category", "food"],
          ["createdBy", "u1"],
          ["createdAt", 2],
        ]),
      );
      votes.set("p1:u2", 1);
      stops.set("p1", { day: 1, order: "a0" });
    });
  };

  it("목록에 나오고, 이름과 카테고리를 고치고, 지울 수 있다", () => {
    const doc = new Y.Doc();
    setup(doc);

    expect(readPins(doc).map((pin) => pin.id)).toEqual(["p1", "k1"]);
    expect(renamePin(doc, "p1", "고친 이름", ORIGIN)).toBe(true);
    expect(setPinCategory(doc, "p1", "cafe", ORIGIN)).toBe(true);
    expect(readPin(doc, "p1")).toMatchObject({
      kind: "dropped",
      position: null,
      name: "고친 이름",
      category: "cafe",
    });

    expect(deletePin(doc, "p1", { participantId: "u1", origin: ORIGIN })).toBe(
      true,
    );
    expect(deletePin(doc, "k1", { participantId: "u1", origin: ORIGIN })).toBe(
      true,
    );
    expect(snapshot(doc)).toEqual({
      pins: {},
      stops: {},
      votes: {},
      lodging: {},
    });
  });

  it("직접 핀이면 옮겨서 위치를 줄 수 있다. kakao 키가 있으면 옮기지 않는다", () => {
    const doc = new Y.Doc();
    setup(doc);

    expect(movePin(doc, "p1", BUSAN, ORIGIN)).toBe(true);
    expect(readPin(doc, "p1")).toMatchObject({ position: BUSAN });
    expect(movePin(doc, "k1", BUSAN, ORIGIN)).toBe(false);
    expect(readPin(doc, "k1")).toMatchObject({
      kind: "dropped",
      position: null,
    });
  });

  it("한 사람이 지우는 동안 다른 사람이 이름을 고치면 핀이 없다", () => {
    const [a, b] = twoDocs(setup);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    renamePin(b, "p1", "살려 줘", ORIGIN);
    sync(a, b);

    expect(readPin(a, "p1")).toBeNull();
    expect(tripMaps(a).votes.toJSON()).toEqual({});
    expectSameDocs(a, b);
  });

  it("두 사람이 동시에 위치를 주면 한 사람의 위치만 온전히 남는다", () => {
    const [a, b] = twoDocs(setup);
    movePin(a, "p1", BUSAN, ORIGIN);
    movePin(b, "p1", JEJU, ORIGIN);
    sync(a, b);

    const pin = readPin(a, "p1");
    expect(pin?.kind).toBe("dropped");
    expect([BUSAN, JEJU]).toContainEqual(
      pin?.kind === "dropped" ? pin.position : null,
    );
    expectSameDocs(a, b);
  });

  it("kakao 키가 틀린 핀은 position이 있어도 null로 읽고, 옮기지 않는다", () => {
    const doc = new Y.Doc();
    tripMaps(doc).pins.set(
      "k2",
      new Y.Map<unknown>([
        ["kakao", { placeId: " ", query: "x" }],
        ["position", SEOUL],
        ["createdBy", "u1"],
        ["createdAt", 1],
      ]),
    );
    const update = vi.fn();
    doc.on("update", update);

    expect(readPin(doc, "k2")).toMatchObject({
      kind: "dropped",
      position: null,
    });
    expect(movePin(doc, "k2", BUSAN, ORIGIN)).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(
      (tripMaps(doc).pins.get("k2") as Y.Map<unknown>).get("position"),
    ).toEqual(SEOUL);
  });

  it("Y.Map이 아닌 값은 핀이 아니라서 지우지 않는다", () => {
    const doc = new Y.Doc();
    const { pins, stops } = tripMaps(doc);
    doc.transact(() => {
      pins.set("junk", { position: SEOUL });
      stops.set("junk", { day: 1, order: "a0" });
    });
    const update = vi.fn();
    doc.on("update", update);

    expect(
      deletePin(doc, "junk", { participantId: "u1", origin: ORIGIN }),
    ).toBe(false);
    expect(update).not.toHaveBeenCalled();
    expect(readPin(doc, "junk")).toBeNull();
  });

  it("한 사람이 위치를 주는 동안 다른 사람이 메모를 쓰면 둘 다 남는다", () => {
    const [a, b] = twoDocs(setup);
    movePin(a, "p1", JEJU, ORIGIN);
    setPinMemo(b, "p1", "다시 찍음", ORIGIN);
    sync(a, b);

    expect(readPin(b, "p1")).toMatchObject({
      position: JEJU,
      memo: "다시 찍음",
    });
    expectSameDocs(a, b);
  });
});

describe("동시 편집", () => {
  const setup = (doc: Y.Doc) => {
    createDroppedPin(
      doc,
      { position: SEOUL, name: "처음" },
      ctx({ newId: () => "p1" }),
    );
  };

  it("이름 고치기와 옮기기가 동시에 일어나도 둘 다 남는다", () => {
    const [a, b] = twoDocs(setup);
    renamePin(a, "p1", "시청", ORIGIN);
    movePin(b, "p1", BUSAN, ORIGIN);
    sync(a, b);

    expect(readPin(a, "p1")).toMatchObject({ name: "시청", position: BUSAN });
    expectSameDocs(a, b);
  });

  it("메모와 카테고리를 동시에 고쳐도 둘 다 남는다", () => {
    const [a, b] = twoDocs(setup);
    setPinMemo(a, "p1", "예약 필요", ORIGIN);
    setPinCategory(b, "p1", "sight", ORIGIN);
    sync(a, b);

    expect(readPin(b, "p1")).toMatchObject({
      memo: "예약 필요",
      category: "sight",
    });
    expectSameDocs(a, b);
  });

  it("두 사람이 같은 핀을 동시에 옮기면 한 사람의 위치만 온전히 남는다", () => {
    const [a, b] = twoDocs(setup);
    movePin(a, "p1", BUSAN, ORIGIN);
    movePin(b, "p1", JEJU, ORIGIN);
    sync(a, b);

    const position = (readPin(a, "p1") as { position: unknown }).position;
    expect([BUSAN, JEJU]).toContainEqual(position);
    expectSameDocs(a, b);
  });

  it("지우기와 이름 고치기가 동시에 일어나면 핀이 없다", () => {
    const [a, b] = twoDocs(setup);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    renamePin(b, "p1", "살려 줘", ORIGIN);
    sync(a, b);

    expect(readPin(a, "p1")).toBeNull();
    expect(readPins(b)).toEqual([]);
    expectSameDocs(a, b);
  });

  it("지우기와 옮기기가 동시에 일어나도 핀이 없다", () => {
    const [a, b] = twoDocs(setup);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    movePin(b, "p1", JEJU, ORIGIN);
    sync(a, b);

    expect(readPins(a)).toEqual([]);
    expectSameDocs(a, b);
  });

  it("지우기와 투표가 동시에 일어나면 표는 고아로 남고, 읽는 쪽이 거른다", () => {
    const [a, b] = twoDocs(setup);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    // 투표 함수는 M4에서 만든다. 여기서는 키 규칙대로 직접 쓴다.
    b.transact(() => tripMaps(b).votes.set("p1:u2", 2000), ORIGIN);
    sync(a, b);

    expect(tripMaps(a).votes.toJSON()).toEqual({ "p1:u2": 2000 });
    const liveVotes = Array.from(tripMaps(a).votes.keys()).filter(
      (key) => readPin(a, key.split(":")[0] ?? "") !== null,
    );
    expect(liveVotes).toEqual([]);
    expectSameDocs(a, b);
  });

  it("두 사람이 같은 핀을 동시에 지워도 두 문서가 같다", () => {
    const [a, b] = twoDocs(setup);
    b.transact(() => tripMaps(b).votes.set("p1:u2", 1), ORIGIN);
    sync(a, b);
    expect(deletePin(a, "p1", { participantId: "u1", origin: ORIGIN })).toBe(
      true,
    );
    expect(deletePin(b, "p1", { participantId: "u1", origin: ORIGIN })).toBe(
      true,
    );
    sync(a, b);

    expect(snapshot(a)).toEqual({
      pins: {},
      stops: {},
      votes: {},
      lodging: {},
    });
    expectSameDocs(a, b);
  });

  it("다른 사람의 변경도 observePins로 알린다", () => {
    const [a, b] = twoDocs(setup);
    const listener = vi.fn();
    const stop = observePins(a, listener);

    renamePin(b, "p1", "바뀜", ORIGIN);
    sync(a, b);
    expect(listener).toHaveBeenCalledTimes(1);

    createDroppedPin(a, { position: JEJU }, ctx());
    expect(listener).toHaveBeenCalledTimes(2);

    stop();
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("지우기", () => {
  const setup = (doc: Y.Doc) => {
    createDroppedPin(doc, { position: SEOUL }, ctx({ newId: () => "p1" }));
    createDroppedPin(doc, { position: BUSAN }, ctx({ newId: () => "p10" }));
    const { stops, votes, lodging } = tripMaps(doc);
    doc.transact(() => {
      votes.set("p1:u1", 1);
      votes.set("p1:u2", 2);
      votes.set("p10:u1", 3);
      stops.set("p1", { day: 1, order: "a0" });
      stops.set("p10", { day: 1, order: "a1" });
      lodging.set("1", { pinId: "p1", by: "u1", at: 1 });
      lodging.set("2", { pinId: "p10", by: "u1", at: 1 });
    });
  };

  it("핀과 그 핀의 동선 항목, 숙소 확정, 표를 지운다. p1을 지워도 p10의 것은 남는다", () => {
    const doc = new Y.Doc();
    setup(doc);

    expect(deletePin(doc, "p1", { participantId: "u1", origin: ORIGIN })).toBe(
      true,
    );
    expect(snapshot(doc)).toEqual({
      pins: {
        p10: {
          position: BUSAN,
          category: "other",
          createdBy: "u1",
          createdAt: 1000,
        },
      },
      stops: { p10: { day: 1, order: "a1" } },
      votes: { "p10:u1": 3 },
      lodging: { "2": { pinId: "p10", by: "u1", at: 1 } },
    });
  });

  it("지우기 하나는 트랜잭션 하나다", () => {
    const doc = new Y.Doc();
    setup(doc);
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));
    deletePin(doc, "p1", { participantId: "u1", origin: ORIGIN });
    expect(origins).toEqual([ORIGIN]);
  });

  it("지우는 동안 다른 사람이 Day를 바꾼 항목은 남는다(고아)", () => {
    const [a, b] = twoDocs(setup);
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    b.transact(
      () => tripMaps(b).stops.set("p1", { day: 3, order: "a0" }),
      ORIGIN,
    );
    sync(a, b);

    expect(tripMaps(a).stops.toJSON()).toEqual({
      p10: { day: 1, order: "a1" },
      p1: { day: 3, order: "a0" },
    });
    expect(readPin(a, "p1")).toBeNull();
    expectSameDocs(a, b);
  });
});

describe("원본 링크와 미리보기 사진(결정 0024)", () => {
  it("http·https 주소만 쓰고 읽는다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      {
        position: SEOUL,
        sourceUrl: "https://blog.example.com/post/1",
        imageUrl: "http://img.example.com/a.jpg",
      },
      ctx(),
    );
    expect(readPin(doc, id)).toMatchObject({
      sourceUrl: "https://blog.example.com/post/1",
      imageUrl: "http://img.example.com/a.jpg",
    });

    for (const bad of [
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "/relative.jpg",
      " https://a.example.com",
      "https://a.example.com/" + "x".repeat(2000),
    ]) {
      expect(() =>
        createDroppedPin(doc, { position: SEOUL, imageUrl: bad }, ctx()),
      ).toThrow(RangeError);
    }
  });

  it("문서에 틀린 주소가 있으면 없는 것으로 읽는다", () => {
    const doc = new Y.Doc();
    const id = createKakaoPin(doc, { placeId: "1", query: "부산역" }, ctx());
    const map = tripMaps(doc).pins.get(id) as Y.Map<unknown>;
    map.set("sourceUrl", "javascript:alert(1)");
    map.set("imageUrl", 42);

    const pin = readPin(doc, id);
    expect(pin).not.toHaveProperty("sourceUrl");
    expect(pin).not.toHaveProperty("imageUrl");
  });
});

describe("1박 가격", () => {
  it("원 단위 정수를 쓰고 null이면 키를 지운다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: BUSAN, category: "lodging" },
      ctx({ newId: () => "h1" }),
    );
    const writes = vi.fn();
    doc.on("afterTransaction", writes);

    expect(setPinPrice(doc, id, 140_000, ORIGIN)).toBe(true);
    expect(readPin(doc, id)?.pricePerNight).toBe(140_000);
    expect(setPinPrice(doc, id, 140_000, ORIGIN)).toBe(true);
    expect(writes).toHaveBeenCalledTimes(1);

    expect(setPinPrice(doc, id, 0, ORIGIN)).toBe(true);
    expect(readPin(doc, id)?.pricePerNight).toBe(0);
    expect(setPinPrice(doc, id, null, ORIGIN)).toBe(true);
    expect(readPin(doc, id)).not.toHaveProperty("pricePerNight");
    expect(setPinPrice(doc, "nope", 1, ORIGIN)).toBe(false);
  });

  it("범위 밖이거나 정수가 아니면 던지고, 문서의 틀린 값은 없는 것으로 읽는다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(doc, { position: BUSAN }, ctx());
    for (const bad of [-1, 1.5, PRICE_MAX + 1, Number.NaN]) {
      expect(() => setPinPrice(doc, id, bad, ORIGIN)).toThrow(RangeError);
    }
    const map = tripMaps(doc).pins.get(id) as Y.Map<unknown>;
    map.set("pricePerNight", "14만 원");
    expect(readPin(doc, id)).not.toHaveProperty("pricePerNight");
  });

  it("두 사람이 동시에 다른 가격을 적으면 한 값만 남고 두 문서가 같다", () => {
    const [a, b] = twoDocs((doc) =>
      createDroppedPin(doc, { position: BUSAN }, ctx({ newId: () => "h1" })),
    );
    setPinPrice(a, "h1", 140_000, ORIGIN);
    setPinPrice(b, "h1", 90_000, ORIGIN);
    renamePin(b, "h1", "광안리 숙소", ORIGIN);
    sync(a, b);

    expect(readPin(a, "h1")).toEqual(readPin(b, "h1"));
    expect([140_000, 90_000]).toContain(readPin(a, "h1")?.pricePerNight);
    expect(readPin(a, "h1")?.name).toBe("광안리 숙소");
  });
});

describe("해외 장소 핀(결정 0088)", () => {
  const OSAKA = { lat: 34.6687, lng: 135.5023 };

  it("위치, 이름, OpenStreetMap id를 직접 핀으로 저장한다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(
      doc,
      { position: OSAKA, osm: "node/2345678901", name: "Ichiran Dotonbori" },
      ctx({ newId: () => "p1" }),
    );
    expect(tripMaps(doc).pins.toJSON()).toEqual({
      p1: {
        position: OSAKA,
        osm: "node/2345678901",
        name: "Ichiran Dotonbori",
        category: "other",
        createdBy: "u1",
        createdAt: 1000,
      },
    });
    expect(readPin(doc, id)).toMatchObject({
      kind: "dropped",
      position: OSAKA,
      osm: "node/2345678901",
    });
    expect(pinPlaceKey(readPin(doc, id)!)).toBe("node/2345678901");
    expect(findPinsByOsmId(doc, "node/2345678901").map((p) => p.id)).toEqual([
      "p1",
    ]);
  });

  it("OpenStreetMap id 꼴이 아니면 던지고 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    for (const osm of [
      "",
      "node/0",
      "node/-1",
      "nodes/1",
      "node/1/",
      " node/1",
      "way/12345678901234567",
      "javascript:alert(1)",
    ]) {
      expect(() =>
        createDroppedPin(doc, { position: OSAKA, osm }, ctx()),
      ).toThrow(RangeError);
    }
    expect(tripMaps(doc).pins.size).toBe(0);
    expect(isOsmId("relation/7")).toBe(true);
    expect(isOsmId("way/9999999999999999")).toBe(true);
  });

  it("문서의 틀린 osm은 없는 것으로 읽고, 카카오 핀의 osm은 읽지 않는다", () => {
    const doc = new Y.Doc();
    tripMaps(doc).pins.set(
      "bad",
      new Y.Map<unknown>([
        ["position", OSAKA],
        ["osm", "node/abc"],
      ]),
    );
    tripMaps(doc).pins.set(
      "kakao",
      new Y.Map<unknown>([
        ["kakao", { placeId: "1", query: "국밥" }],
        ["osm", "node/1"],
      ]),
    );
    expect(readPin(doc, "bad")).not.toHaveProperty("osm");
    expect(readPin(doc, "kakao")).not.toHaveProperty("osm");
    expect(pinPlaceKey(readPin(doc, "kakao")!)).toBe("1");
    expect(pinPlaceKey(readPin(doc, "bad")!)).toBeNull();
  });

  it("옮겨도 OpenStreetMap id는 그대로 남는다", () => {
    const doc = new Y.Doc();
    const id = createDroppedPin(doc, { position: OSAKA, osm: "way/42" }, ctx());
    expect(movePin(doc, id, SEOUL, ORIGIN)).toBe(true);
    expect(readPin(doc, id)).toMatchObject({ position: SEOUL, osm: "way/42" });
  });

  it("두 사람이 같은 해외 장소를 동시에 넣으면 핀이 둘 남고 두 문서가 같다", () => {
    const [a, b] = twoDocs(() => undefined);
    const mine = createDroppedPin(
      a,
      { position: OSAKA, osm: "node/5", name: "Osaka Castle" },
      ctx({ participantId: "u1" }),
    );
    const theirs = createDroppedPin(
      b,
      { position: OSAKA, osm: "node/5", name: "Osaka Castle" },
      ctx({ participantId: "u2" }),
    );
    sync(a, b);
    expectSameDocs(a, b);
    expect(
      findPinsByOsmId(a, "node/5")
        .map((p) => p.id)
        .sort(),
    ).toEqual([mine, theirs].sort());
  });

  it("한 사람이 옮기는 동안 다른 사람이 이름을 고쳐도 둘 다 남고 osm은 그대로다", () => {
    const [a, b] = twoDocs((doc) =>
      createDroppedPin(
        doc,
        { position: OSAKA, osm: "node/5", name: "Osaka Castle" },
        ctx({ newId: () => "p1" }),
      ),
    );
    movePin(a, "p1", BUSAN, ORIGIN);
    renamePin(b, "p1", "오사카성", ORIGIN);
    sync(a, b);
    expectSameDocs(a, b);
    expect(readPin(a, "p1")).toMatchObject({
      position: BUSAN,
      name: "오사카성",
      osm: "node/5",
    });
  });
});
