import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addCandidates, pinsByPlaceId } from "./candidates";
import {
  createKakaoPin,
  findPinsByOsmId,
  findPinsByPlaceId,
  readPin,
  readPins,
  type PinWriteContext,
} from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import { vote } from "./votes";

const ORIGIN = Symbol("test");

function ctx(
  participantId = "u1",
  overrides: Partial<PinWriteContext> = {},
): PinWriteContext {
  let n = 0;
  return {
    participantId,
    origin: ORIGIN,
    now: () => 1000,
    newId: () => `${participantId}-pin-${++n}`,
    ...overrides,
  };
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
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

const HAEUNDAE = { placeId: "111", query: "해운대" };
const JAGALCHI = { placeId: "222", query: "자갈치시장" };

describe("붙여넣기 후보 넣기", () => {
  it("후보들을 한 트랜잭션에서 만들고 되돌리기 한 번에 모두 사라진다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    let transactions = 0;
    doc.on("afterTransaction", () => transactions++);

    const results = addCandidates(
      doc,
      [
        {
          kakao: HAEUNDAE,
          sourceUrl: "https://blog.example.com/a",
          imageUrl: "https://img.example.com/a.jpg",
        },
        { position: { lat: 35.1, lng: 129.0 }, name: "할머니 국밥" },
      ],
      { ...ctx(), origin: undo.origin },
    );

    expect(transactions).toBe(1);
    expect(results).toEqual([
      { status: "created", pinId: "u1-pin-1" },
      { status: "created", pinId: "u1-pin-2" },
    ]);
    expect(readPin(doc, "u1-pin-1")).toMatchObject({
      kind: "kakao",
      kakao: HAEUNDAE,
      sourceUrl: "https://blog.example.com/a",
      imageUrl: "https://img.example.com/a.jpg",
    });
    expect(readPin(doc, "u1-pin-2")).toMatchObject({
      kind: "dropped",
      name: "할머니 국밥",
      position: { lat: 35.1, lng: 129.0 },
    });

    expect(undo.undo()).toBe(true);
    expect(readPins(doc)).toEqual([]);
  });

  it("같은 장소 id의 핀이 있으면 만들지 않고 그 핀을 알린다", () => {
    const doc = new Y.Doc();
    const existing = createKakaoPin(
      doc,
      { ...HAEUNDAE, query: "해운대 해수욕장" },
      ctx("u0"),
    );

    const results = addCandidates(
      doc,
      [{ kakao: HAEUNDAE }, { kakao: JAGALCHI }],
      ctx(),
    );

    expect(results).toEqual([
      { status: "exists", pinId: existing },
      { status: "created", pinId: "u1-pin-1" },
    ]);
    expect(findPinsByPlaceId(doc, "111")).toHaveLength(1);
  });

  it("한 번에 같은 장소가 두 번 나오면 하나만 만든다", () => {
    const doc = new Y.Doc();

    const results = addCandidates(
      doc,
      [
        { kakao: HAEUNDAE },
        { kakao: { placeId: "111", query: "해운대 해변" } },
      ],
      ctx(),
    );

    expect(results).toEqual([
      { status: "created", pinId: "u1-pin-1" },
      { status: "exists", pinId: "u1-pin-1" },
    ]);
    expect(readPin(doc, "u1-pin-1")).toMatchObject({ kakao: HAEUNDAE });
  });

  it("모두 이미 있으면 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    createKakaoPin(doc, HAEUNDAE, ctx("u0"));
    let transactions = 0;
    doc.on("afterTransaction", () => transactions++);

    addCandidates(doc, [{ kakao: HAEUNDAE }], ctx());

    expect(transactions).toBe(0);
  });

  it("입력 하나가 잘못되면 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();

    expect(() =>
      addCandidates(
        doc,
        [
          { kakao: HAEUNDAE },
          { kakao: JAGALCHI, imageUrl: "javascript:alert(1)" },
        ],
        ctx(),
      ),
    ).toThrow(RangeError);
    expect(readPins(doc)).toEqual([]);
  });

  it("연결이 끊긴 두 사람이 같은 장소를 넣으면 핀 둘이 모두 남고 두 문서가 같아진다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();

    const ra = addCandidates(
      a,
      [{ kakao: HAEUNDAE }],
      ctx("u1", { now: () => 1000 }),
    );
    const rb = addCandidates(
      b,
      [{ kakao: { placeId: "111", query: "해운대 해수욕장" } }],
      ctx("u2", { now: () => 2000 }),
    );
    // 각자 그 핀에 투표한다.
    vote(a, "u1-pin-1", "u1", ORIGIN);
    vote(b, "u2-pin-1", "u2", ORIGIN);
    sync(a, b);

    expect(ra).toEqual([{ status: "created", pinId: "u1-pin-1" }]);
    expect(rb).toEqual([{ status: "created", pinId: "u2-pin-1" }]);
    // 자동으로 하나를 지우지 않는다. 두 핀과 두 표가 모두 남는다.
    expect(findPinsByPlaceId(a, "111").map((p) => p.id)).toEqual([
      "u1-pin-1",
      "u2-pin-1",
    ]);
    expect(Object.keys(tripMaps(a).votes.toJSON()).sort()).toEqual([
      "u1-pin-1:u1",
      "u2-pin-1:u2",
    ]);
    expect(snapshot(a)).toEqual(snapshot(b));

    // 합친 뒤에 다시 넣으면 양쪽 모두 먼저 만든 핀을 "이미 있음"으로 알린다.
    expect(pinsByPlaceId(a).get("111")).toBe("u1-pin-1");
    expect(pinsByPlaceId(b).get("111")).toBe("u1-pin-1");
    expect(addCandidates(b, [{ kakao: HAEUNDAE }], ctx("u2"))).toEqual([
      { status: "exists", pinId: "u1-pin-1" },
    ]);
  });

  it("남이 같은 장소 핀을 지우는 동안 넣으면 내 핀이 남는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const old = createKakaoPin(a, HAEUNDAE, ctx("u0"));
    sync(a, b);

    // a는 이미 있어서 넣지 않았고, b는 지운 뒤 다시 넣었다.
    tripMaps(b).pins.delete(old);
    const rb = addCandidates(b, [{ kakao: HAEUNDAE }], ctx("u2"));
    const ra = addCandidates(a, [{ kakao: HAEUNDAE }], ctx("u1"));
    sync(a, b);

    expect(ra).toEqual([{ status: "exists", pinId: old }]);
    expect(rb).toEqual([{ status: "created", pinId: "u2-pin-1" }]);
    expect(findPinsByPlaceId(a, "111").map((p) => p.id)).toEqual(["u2-pin-1"]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });
});

describe("해외 장소 후보(결정 0088)", () => {
  const CASTLE = {
    position: { lat: 34.6873, lng: 135.5259 },
    osm: "way/1",
    name: "Osaka Castle",
  };

  it("같은 OpenStreetMap 장소의 핀이 있거나 앞 후보와 같으면 만들지 않는다", () => {
    const doc = new Y.Doc();
    const [existing] = addCandidates(doc, [CASTLE], ctx("u0"));

    const results = addCandidates(
      doc,
      [
        CASTLE,
        { ...CASTLE, osm: "node/2", name: "Dotonbori" },
        { ...CASTLE, osm: "node/2", name: "Dotonbori" },
        // OpenStreetMap id가 없는 직접 핀은 위치가 같아도 늘 만든다.
        { position: CASTLE.position },
      ],
      ctx(),
    );

    expect(results).toEqual([
      { status: "exists", pinId: existing?.pinId },
      { status: "created", pinId: "u1-pin-1" },
      { status: "exists", pinId: "u1-pin-1" },
      { status: "created", pinId: "u1-pin-2" },
    ]);
    expect(pinsByPlaceId(doc)).toEqual(
      new Map([
        ["way/1", existing?.pinId],
        ["node/2", "u1-pin-1"],
      ]),
    );
  });

  it("카카오 장소 id와 OpenStreetMap id는 섞이지 않는다", () => {
    const doc = new Y.Doc();
    createKakaoPin(doc, { placeId: "1", query: "해운대" }, ctx("u0"));
    const results = addCandidates(doc, [{ ...CASTLE, osm: "node/1" }], ctx());
    expect(results).toEqual([{ status: "created", pinId: "u1-pin-1" }]);
  });

  it("두 사람이 같은 해외 장소를 동시에 넣으면 핀이 둘 남고 두 문서가 같다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    addCandidates(a, [CASTLE], ctx("u1"));
    addCandidates(b, [CASTLE], ctx("u2"));
    sync(a, b);
    expect(snapshot(a)).toEqual(snapshot(b));
    expect(pinsByPlaceId(a).get("way/1")).toBe(pinsByPlaceId(b).get("way/1"));
    expect(readPins(a).filter((pin) => pin.kind === "dropped")).toHaveLength(2);
    expect(findPinsByOsmId(a, "way/1")).toHaveLength(2);
  });
});
