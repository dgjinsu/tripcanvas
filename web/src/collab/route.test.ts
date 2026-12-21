import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { createDroppedPin, deletePin, readPin, setPinCategory } from "./pins";
import {
  addPlaceToDay,
  confirmPin,
  moveStop,
  observeRoute,
  placePin,
  readRoute,
  setPinDay,
  unconfirmPin,
  type ConfirmContext,
} from "./route";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const ORIGIN = Symbol("test");
const DAYS = 3;

function ctx(participantId = "u1", at = 100): ConfirmContext {
  return { participantId, origin: ORIGIN, now: () => at };
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

function withPins(...ids: string[]): (doc: Y.Doc) => void {
  return (doc) => {
    ids.forEach((id, i) =>
      createDroppedPin(
        doc,
        { position: SEOUL },
        {
          participantId: "u1",
          origin: ORIGIN,
          newId: () => id,
          now: () => i,
        },
      ),
    );
  };
}

function twoDocs(setup: (doc: Y.Doc) => void): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  setup(a);
  sync(a, b);
  return [a, b];
}

function snapshot(doc: Y.Doc) {
  const { pins, stops } = tripMaps(doc);
  return { pins: pins.toJSON(), stops: stops.toJSON() };
}

const stopsOf = (doc: Y.Doc) => tripMaps(doc).stops.toJSON();
const dayList = (doc: Y.Doc, day: number) =>
  readRoute(doc, DAYS).days.get(day) ?? [];

describe("확정", () => {
  it("Day를 고르면 확정과 그 Day 맨 뒤의 동선 항목을 한 트랜잭션에서 쓴다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2")(doc);
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));

    expect(confirmPin(doc, "p1", 2, ctx("u2", 50))).toBe(true);
    expect(confirmPin(doc, "p2", 2, ctx())).toBe(true);

    expect(origins).toEqual([ORIGIN, ORIGIN]);
    expect(readPin(doc, "p1")?.confirmed).toEqual({ by: "u2", at: 50 });
    expect(Object.keys(stopsOf(doc))).toEqual(["p1", "p2"]);
    expect(dayList(doc, 2)).toEqual(["p1", "p2"]);
    expect(readRoute(doc, DAYS).dayOf.get("p2")).toBe(2);
  });

  it("나중에 정하기면 Day가 없는 확정 핀이 된다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    confirmPin(doc, "p1", null, ctx());

    expect(readPin(doc, "p1")?.confirmed).toBeDefined();
    expect(stopsOf(doc)).toEqual({});
    expect(readRoute(doc, DAYS).unscheduled).toEqual(["p1"]);
  });

  it("숙소 핀은 확정하지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    setPinCategory(doc, "p1", "lodging", ORIGIN);

    expect(confirmPin(doc, "p1", 1, ctx())).toBe(false);
    expect(readPin(doc, "p1")?.confirmed).toBeUndefined();
    expect(stopsOf(doc)).toEqual({});
  });

  it("없는 핀은 false고, 틀린 Day는 던진다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    expect(confirmPin(doc, "nope", 1, ctx())).toBe(false);
    expect(() => confirmPin(doc, "p1", 0, ctx())).toThrow(RangeError);
    expect(() => confirmPin(doc, "p1", 1.5, ctx())).toThrow(RangeError);
    expect(() => confirmPin(doc, "p1", 1, ctx(""))).toThrow(RangeError);
  });

  it("확정을 되돌리면 확정과 동선 항목을 함께 지운다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    confirmPin(doc, "p1", 1, ctx());

    expect(unconfirmPin(doc, "p1", ORIGIN)).toBe(true);
    expect(readPin(doc, "p1")?.confirmed).toBeUndefined();
    expect(stopsOf(doc)).toEqual({});
    expect(unconfirmPin(doc, "nope", ORIGIN)).toBe(false);
  });

  it("되돌리기 한 번에 확정과 동선 항목이 함께 돌아간다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    const before = snapshot(doc);
    const undo = createTripUndo(doc);
    confirmPin(doc, "p1", 1, { ...ctx(), origin: undo.origin });

    expect(undo.undo()).toBe(true);
    expect(snapshot(doc)).toEqual(before);
    expect(undo.canUndo()).toBe(false);
  });
});

describe("장소를 Day에 바로 넣기", () => {
  const place = (placeId: string) => ({ kakao: { placeId, query: "국밥" } });

  it("핀과 확정과 동선을 한 번에 쓰고, 되돌리기 한 번에 사라진다", () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    const write = { participantId: "u1", origin: undo.origin };
    const first = addPlaceToDay(doc, place("1"), 2, write);
    const updates = vi.fn();
    doc.on("update", updates);
    const second = addPlaceToDay(doc, place("2"), 2, write);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(dayList(doc, 2)).toEqual([first, second]);
    expect(readPin(doc, second)?.confirmed).toMatchObject({ by: "u1" });
    undo.undo();
    expect(dayList(doc, 2)).toEqual([first]);
    expect(readPin(doc, second)).toBeNull();
  });

  it("둘이 같은 Day에 동시에 넣으면 둘 다 남고 순서가 같다", () => {
    const [a, b] = twoDocs(() => undefined);
    const mine = addPlaceToDay(a, place("1"), 1, ctx("u1"));
    const theirs = addPlaceToDay(b, place("2"), 1, ctx("u2"));
    sync(a, b);
    expect(dayList(a, 1)).toEqual(dayList(b, 1));
    expect([...dayList(a, 1)].sort()).toEqual([mine, theirs].sort());
  });

  it("둘이 같은 장소를 동시에 넣으면 핀이 둘 남고 순서가 같다", () => {
    const [a, b] = twoDocs(() => undefined);
    const mine = addPlaceToDay(a, place("1"), 1, ctx("u1"));
    const theirs = addPlaceToDay(b, place("1"), 1, ctx("u2"));
    sync(a, b);
    expect(mine).not.toBe(theirs);
    expect(dayList(a, 1)).toEqual(dayList(b, 1));
    expect(dayList(a, 1)).toHaveLength(2);
  });

  it("해외 장소는 위치, 이름, OpenStreetMap id를 담은 직접 핀으로 Day에 넣는다", () => {
    const [a, b] = twoDocs(() => undefined);
    const mine = addPlaceToDay(
      a,
      {
        position: { lat: 34.6687, lng: 135.5023 },
        osm: "node/2345678901",
        name: "Ichiran Dotonbori",
      },
      1,
      ctx("u1"),
    );
    const theirs = addPlaceToDay(
      b,
      { position: { lat: 34.6687, lng: 135.5023 }, osm: "node/2345678901" },
      1,
      ctx("u2"),
    );
    sync(a, b);
    expect(dayList(a, 1)).toEqual(dayList(b, 1));
    expect([...dayList(a, 1)].sort()).toEqual([mine, theirs].sort());
    expect(snapshot(a)).toEqual(snapshot(b));
    expect(readPin(a, mine)).toMatchObject({
      kind: "dropped",
      position: { lat: 34.6687, lng: 135.5023 },
      osm: "node/2345678901",
      name: "Ichiran Dotonbori",
      confirmed: { by: "u1" },
    });
    expect(readPin(b, theirs)).toEqual(readPin(a, theirs));
  });

  it("넣은 뒤 남이 Day를 바꿔도 되돌리면 핀과 동선 항목이 함께 사라진다", () => {
    const [a, b] = twoDocs(() => undefined);
    const undo = createTripUndo(a);
    const id = addPlaceToDay(a, place("1"), 1, {
      participantId: "u1",
      origin: undo.origin,
    });
    sync(a, b);
    setPinDay(b, id, 2, ORIGIN);
    sync(a, b);
    undo.undo();
    sync(a, b);
    for (const doc of [a, b]) {
      expect(readPin(doc, id)).toBeNull();
      expect(dayList(doc, 1)).toEqual([]);
      expect(dayList(doc, 2)).toEqual([]);
    }
  });
});

describe("Day 바꾸기", () => {
  it("새 Day 맨 뒤로 간다. 같은 Day면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmPin(doc, "p1", 1, ctx());
    confirmPin(doc, "p2", 2, ctx());
    confirmPin(doc, "p3", 2, ctx());

    expect(setPinDay(doc, "p1", 2, ORIGIN)).toBe(true);
    expect(dayList(doc, 2)).toEqual(["p2", "p3", "p1"]);
    expect(dayList(doc, 1)).toEqual([]);

    const update = vi.fn();
    doc.on("update", update);
    expect(setPinDay(doc, "p1", 2, ORIGIN)).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it("null이면 Day를 뺀다. 확정이 아니면 false다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2")(doc);
    confirmPin(doc, "p1", 1, ctx());

    expect(setPinDay(doc, "p1", null, ORIGIN)).toBe(true);
    expect(readRoute(doc, DAYS).unscheduled).toEqual(["p1"]);
    expect(setPinDay(doc, "p2", 1, ORIGIN)).toBe(false);
    expect(stopsOf(doc)).toEqual({});
  });
});

describe("동선 읽기", () => {
  it("확정이 아닌 핀과 숙소 핀의 항목은 동선에 나오지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmPin(doc, "p3", 1, ctx());
    setPinCategory(doc, "p3", "lodging", ORIGIN);
    doc.transact(() => tripMaps(doc).stops.set("p1", { day: 1, order: "a0" }));

    const route = readRoute(doc, DAYS);
    expect(route.days.size).toBe(0);
    expect(route.unscheduled).toEqual([]);
    // 숙소 핀은 확정 필드를 읽지 않는다.
    expect(readPin(doc, "p3")?.confirmed).toBeUndefined();
  });

  it("기간 밖 Day와 모양이 틀린 항목은 Day가 없는 확정 핀으로 본다. 항목은 지우지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3", "p4")(doc);
    for (const id of ["p1", "p2", "p3", "p4"]) {
      confirmPin(doc, id, null, ctx());
    }
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      stops.set("p1", { day: 5, order: "a0" });
      stops.set("p2", { day: 1, order: "" });
      stops.set("p3", { day: "1", order: "a0" });
      stops.set("p4", { day: 1, order: "a0" });
    });

    const route = readRoute(doc, DAYS);
    expect(route.unscheduled).toEqual(["p1", "p2", "p3"]);
    expect(route.days.get(1)).toEqual(["p4"]);
    // 기간을 다시 늘리면 돌아온다.
    expect(readRoute(doc, 5).days.get(5)).toEqual(["p1"]);
  });

  it("확정 필드의 모양이 틀려도 확정으로 읽는다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    doc.transact(() =>
      (tripMaps(doc).pins.get("p1") as Y.Map<unknown>).set("confirmed", "yes"),
    );
    expect(readPin(doc, "p1")?.confirmed).toEqual({ by: null, at: null });
  });

  it("순서 키가 같으면 핀 id로 한 번 더 정렬한다", () => {
    const doc = new Y.Doc();
    withPins("p2", "p1")(doc);
    confirmPin(doc, "p2", 1, ctx());
    confirmPin(doc, "p1", null, ctx());
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      stops.set("p1", { day: 1, order: "a0" });
      stops.set("p2", { day: 1, order: "a0" });
    });
    expect(dayList(doc, 1)).toEqual(["p1", "p2"]);
  });
});

describe("동시에 확정", () => {
  it("같은 후보를 동시에 다른 Day로 확정해도 한 Day에만 들어간다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    confirmPin(a, "p1", 1, ctx("u1", 1));
    confirmPin(b, "p1", 2, ctx("u2", 2));
    sync(a, b);

    const route = readRoute(a, DAYS);
    const days = [...route.days.values()].flat();
    expect(days).toEqual(["p1"]);
    expect(route.unscheduled).toEqual([]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("두 사람이 같은 Day 맨 뒤에 동시에 넣으면 순서 키가 같아도 둘 다 들어가고 순서가 같다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p0", "p1", "p2")(doc);
      confirmPin(doc, "p0", 1, ctx());
    });
    confirmPin(a, "p2", 1, ctx("u1"));
    confirmPin(b, "p1", 1, ctx("u2"));
    sync(a, b);

    expect(dayList(a, 1)).toEqual(["p0", "p1", "p2"]);
    expect(dayList(b, 1)).toEqual(dayList(a, 1));
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("확정을 되돌리는 동안 남이 Day를 바꾸면 항목이 남지만 동선에는 나오지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1")(doc);
      confirmPin(doc, "p1", 1, ctx());
    });
    unconfirmPin(a, "p1", ORIGIN);
    setPinDay(b, "p1", 3, ORIGIN);
    sync(a, b);

    expect(Object.keys(stopsOf(a))).toEqual(["p1"]);
    expect(readPin(a, "p1")?.confirmed).toBeUndefined();
    expect(readRoute(a, DAYS).days.size).toBe(0);
    expect(snapshot(a)).toEqual(snapshot(b));

    // 다시 확정하면 새 Day로 덮는다.
    confirmPin(a, "p1", null, ctx());
    expect(stopsOf(a)).toEqual({});
  });

  it("남은 항목과 같은 Day로 다시 확정해도 그 Day 맨 뒤에 들어간다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3")(doc);
      confirmPin(doc, "p1", 1, ctx());
    });
    unconfirmPin(a, "p1", ORIGIN);
    setPinDay(b, "p1", 2, ORIGIN);
    sync(a, b);

    confirmPin(a, "p2", 2, ctx());
    confirmPin(a, "p3", 2, ctx());
    confirmPin(a, "p1", 2, ctx());
    expect(dayList(a, 2)).toEqual(["p2", "p3", "p1"]);
  });

  it("핀을 지우는 동안 남이 확정하면 동선 항목이 고아로 남고 동선에 나오지 않는다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    confirmPin(b, "p1", 1, ctx("u2"));
    sync(a, b);

    expect(readPin(a, "p1")).toBeNull();
    expect(readRoute(a, DAYS).days.size).toBe(0);
    expect(snapshot(a)).toEqual(snapshot(b));
  });
});

/** 핀들을 이 순서로 그 Day에 확정한다 */
function confirmAll(doc: Y.Doc, day: number, ...ids: string[]): void {
  for (const id of ids) {
    confirmPin(doc, id, day, ctx());
  }
}

const orderOf = (doc: Y.Doc, pinId: string) =>
  (tripMaps(doc).stops.get(pinId) as { order: string }).order;

describe("순서 바꾸기", () => {
  it("두 이웃 사이로 옮기고 다른 항목은 건드리지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3", "p4")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3", "p4");
    const before = stopsOf(doc);
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));

    expect(moveStop(doc, "p4", 1, "p1", "p2", ORIGIN)).toBe(true);

    expect(origins).toEqual([ORIGIN]);
    expect(dayList(doc, 1)).toEqual(["p1", "p4", "p2", "p3"]);
    const after = stopsOf(doc);
    expect({ ...after, p4: undefined }).toEqual({ ...before, p4: undefined });
  });

  it("맨 앞과 맨 뒤로 옮긴다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3");

    moveStop(doc, "p3", 1, null, "p1", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p3", "p1", "p2"]);
    moveStop(doc, "p3", 1, "p2", null, ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p1", "p2", "p3"]);
  });

  it("다른 Day의 두 이웃 사이로 옮긴다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p1");
    confirmAll(doc, 2, "p2", "p3");

    expect(moveStop(doc, "p1", 2, "p2", "p3", ORIGIN)).toBe(true);
    expect(dayList(doc, 1)).toEqual([]);
    expect(dayList(doc, 2)).toEqual(["p2", "p1", "p3"]);
  });

  it("Day가 없는 확정 핀을 Day에 넣는다. 빈 Day면 이웃이 없다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2")(doc);
    confirmPin(doc, "p1", null, ctx());

    expect(moveStop(doc, "p1", 3, null, null, ORIGIN)).toBe(true);
    expect(dayList(doc, 3)).toEqual(["p1"]);
    expect(readRoute(doc, DAYS).unscheduled).toEqual([]);
  });

  it("자리가 그대로면 쓰지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3");
    const update = vi.fn();
    doc.on("update", update);

    expect(moveStop(doc, "p2", 1, "p1", "p3", ORIGIN)).toBe(true);
    expect(moveStop(doc, "p1", 1, null, "p2", ORIGIN)).toBe(true);
    expect(update).not.toHaveBeenCalled();
  });

  it("후보, 숙소 핀, 없는 핀은 false고 아무것도 쓰지 않는다. 틀린 Day는 던진다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p2");
    setPinCategory(doc, "p3", "lodging", ORIGIN);
    const before = stopsOf(doc);

    expect(moveStop(doc, "p1", 1, null, null, ORIGIN)).toBe(false);
    expect(moveStop(doc, "p3", 1, null, null, ORIGIN)).toBe(false);
    expect(moveStop(doc, "nope", 1, null, null, ORIGIN)).toBe(false);
    expect(stopsOf(doc)).toEqual(before);
    expect(() => moveStop(doc, "p2", 0, null, null, ORIGIN)).toThrow(
      RangeError,
    );
  });

  it("이웃이 그사이 사라졌으면 남은 이웃을 따른다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3", "p4")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3", "p4");

    // 앞 이웃 p1이 없으면 뒤 이웃 p3 앞으로 간다.
    unconfirmPin(doc, "p1", ORIGIN);
    moveStop(doc, "p4", 1, "p1", "p3", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p2", "p4", "p3"]);

    // 둘 다 없고 앞 이웃을 줬으면 맨 뒤로 간다.
    moveStop(doc, "p2", 1, "gone", "gone2", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p4", "p3", "p2"]);
  });

  it("키가 같은 두 이웃 사이에 넣으면 뒤 이웃의 키를 다시 짓는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3", "p4", "p5")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3", "p4");
    confirmPin(doc, "p5", null, ctx());
    // p1, p2, p3이 모두 같은 키다. 핀 id 순서로 p1, p2, p3, p4가 된다.
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      for (const id of ["p1", "p2", "p3"]) {
        stops.set(id, { day: 1, order: "a1" });
      }
      stops.set("p4", { day: 1, order: "a2" });
    });
    const origins: unknown[] = [];
    doc.on("afterTransaction", (tr) => origins.push(tr.origin));

    expect(moveStop(doc, "p5", 1, "p1", "p2", ORIGIN)).toBe(true);

    expect(origins).toEqual([ORIGIN]);
    expect(dayList(doc, 1)).toEqual(["p1", "p5", "p2", "p3", "p4"]);
    // 키가 모두 다르고 p4의 키는 그대로다.
    const keys = ["p1", "p5", "p2", "p3", "p4"].map((id) => orderOf(doc, id));
    expect(new Set(keys).size).toBe(5);
    expect(orderOf(doc, "p4")).toBe("a2");
    expect(orderOf(doc, "p1")).toBe("a1");
  });

  it("키가 같은 항목들 사이에서 한 칸씩 옮길 수 있다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3");
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      for (const id of ["p1", "p2", "p3"]) {
        stops.set(id, { day: 1, order: "a1" });
      }
    });

    moveStop(doc, "p1", 1, "p2", "p3", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p2", "p1", "p3"]);
    moveStop(doc, "p3", 1, null, "p2", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p3", "p2", "p1"]);
  });

  it("되돌리기 한 번에 옮기기와 다시 지은 키가 함께 돌아간다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "p3")(doc);
    confirmAll(doc, 1, "p1", "p2", "p3");
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      stops.set("p1", { day: 1, order: "a1" });
      stops.set("p2", { day: 1, order: "a1" });
    });
    const before = snapshot(doc);
    const undo = createTripUndo(doc);

    moveStop(doc, "p3", 1, "p1", "p2", undo.origin);
    expect(dayList(doc, 1)).toEqual(["p1", "p3", "p2"]);

    expect(undo.undo()).toBe(true);
    expect(snapshot(doc)).toEqual(before);
    expect(dayList(doc, 1)).toEqual(["p1", "p2", "p3"]);
    expect(undo.canUndo()).toBe(false);
  });
});

describe("동시에 순서 바꾸기", () => {
  it("두 사람이 같은 자리에 동시에 넣으면 키가 같아도 둘 다 남고 순서가 같다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3", "p4");
    });
    moveStop(a, "p4", 1, "p1", "p2", ORIGIN);
    moveStop(b, "p3", 1, "p1", "p2", ORIGIN);
    sync(a, b);

    expect(orderOf(a, "p3")).toBe(orderOf(a, "p4"));
    expect(dayList(a, 1)).toEqual(["p1", "p3", "p4", "p2"]);
    expect(dayList(b, 1)).toEqual(dayList(a, 1));
    expect(snapshot(a)).toEqual(snapshot(b));

    // 그 둘 사이에도 넣을 수 있다.
    moveStop(a, "p2", 1, "p3", "p4", ORIGIN);
    expect(dayList(a, 1)).toEqual(["p1", "p3", "p2", "p4"]);
  });

  it("같은 핀을 동시에 다른 자리로 옮기면 한 자리에만 남고 두 문서가 같다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3");
      confirmAll(doc, 2, "p4");
    });
    moveStop(a, "p3", 1, null, "p1", ORIGIN);
    moveStop(b, "p3", 2, "p4", null, ORIGIN);
    sync(a, b);

    const route = readRoute(a, DAYS);
    const all = [...route.days.values()].flat();
    expect(all.filter((id) => id === "p3")).toEqual(["p3"]);
    expect(all.sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(readRoute(b, DAYS)).toEqual(route);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("옮기는 사이 남이 확정을 되돌리면 항목이 남아도 동선에 나오지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3");
    });
    moveStop(a, "p3", 1, null, "p1", ORIGIN);
    unconfirmPin(b, "p3", ORIGIN);
    sync(a, b);

    expect(readPin(a, "p3")?.confirmed).toBeUndefined();
    expect(dayList(a, 1)).toEqual(["p1", "p2"]);
    expect(readRoute(a, DAYS).unscheduled).toEqual([]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("옮기는 사이 남이 핀을 지우면 고아 항목은 동선에 나오지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3");
    });
    moveStop(a, "p3", 2, null, null, ORIGIN);
    deletePin(b, "p3", { participantId: "u1", origin: ORIGIN });
    sync(a, b);

    expect(readPin(a, "p3")).toBeNull();
    expect(dayList(a, 1)).toEqual(["p1", "p2"]);
    expect(dayList(a, 2)).toEqual([]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("남이 옮긴 이웃 사이에 넣어도 두 문서가 같은 순서가 된다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3", "p4");
    });
    // A는 p4를 p1 뒤로, B는 그 사이 p1을 맨 뒤로 옮긴다.
    moveStop(a, "p4", 1, "p1", "p2", ORIGIN);
    moveStop(b, "p1", 1, "p4", null, ORIGIN);
    sync(a, b);

    const list = dayList(a, 1);
    expect([...list].sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(dayList(b, 1)).toEqual(list);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("키를 다시 짓는 동안 남이 그 항목을 옮기면 한쪽 값만 남고 중복이 없다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3");
      confirmAll(doc, 2, "p4");
      const { stops } = tripMaps(doc);
      doc.transact(() => {
        stops.set("p1", { day: 1, order: "a1" });
        stops.set("p2", { day: 1, order: "a1" });
      });
    });
    // A는 p1과 p2 사이에 넣느라 p2의 키를 다시 짓는다. B는 그 사이 p2를 Day 2로 옮긴다.
    moveStop(a, "p3", 1, "p1", "p2", ORIGIN);
    moveStop(b, "p2", 2, "p4", null, ORIGIN);
    sync(a, b);

    const route = readRoute(a, DAYS);
    expect([...route.days.values()].flat().sort()).toEqual([
      "p1",
      "p2",
      "p3",
      "p4",
    ]);
    expect(readRoute(b, DAYS)).toEqual(route);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("지운 핀을 되돌려 그 자리에 남이 넣은 핀과 키가 같아도 둘 사이에 넣을 수 있다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4", "p5")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3");
      confirmAll(doc, 2, "p4", "p5");
    });
    const undo = createTripUndo(a);
    deletePin(a, "p2", { participantId: "u1", origin: undo.origin });
    sync(a, b);
    // B가 p2가 있던 p1과 p3 사이에 p4를 넣는다. 같은 이웃이라 p2와 같은 키가 된다.
    moveStop(b, "p4", 1, "p1", "p3", ORIGIN);
    sync(a, b);
    expect(undo.undo()).toBe(true);
    sync(a, b);

    expect(orderOf(a, "p2")).toBe(orderOf(a, "p4"));
    expect(dayList(a, 1)).toEqual(["p1", "p2", "p4", "p3"]);

    moveStop(b, "p5", 1, "p2", "p4", ORIGIN);
    sync(a, b);
    expect(dayList(a, 1)).toEqual(["p1", "p2", "p5", "p4", "p3"]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("되돌리기는 내 옮기기 한 단계만 되돌리고 남의 옮기기는 덮지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "p3", "p4")(doc);
      confirmAll(doc, 1, "p1", "p2", "p3", "p4");
    });
    const undo = createTripUndo(a);
    moveStop(a, "p1", 1, "p2", "p3", undo.origin);
    moveStop(a, "p4", 1, null, "p2", undo.origin);
    sync(a, b);
    expect(dayList(a, 1)).toEqual(["p4", "p2", "p1", "p3"]);
    // B가 p1을 다시 옮긴다. A가 그 단계를 되돌려도 B의 값을 덮지 않는다.
    moveStop(b, "p1", 1, "p3", null, ORIGIN);
    sync(a, b);

    const bKey = orderOf(a, "p1");

    // 맨 위 단계(p4 옮기기)만 되돌린다. p4는 원래 키로 돌아가 B가 지은 p1의 키와 같아진다.
    expect(undo.undo()).toBe(true);
    expect(dayList(a, 1)).toEqual(["p2", "p3", "p1", "p4"]);
    // p1 옮기기는 B가 나중에 덮어써서 효과가 없다. 아무것도 바꾸지 않는다.
    expect(undo.undo()).toBe(false);
    expect(orderOf(a, "p1")).toBe(bKey);
    sync(a, b);
    expect(dayList(b, 1)).toEqual(["p2", "p3", "p1", "p4"]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });
});

describe("순서 바꾸기와 다른 쓰기가 겹칠 때", () => {
  it("키가 같은 두 이웃 사이에 두 사람이 동시에 넣어도 두 문서가 같고 사이에 둘 다 들어간다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1", "p2", "x", "y")(doc);
      confirmAll(doc, 1, "x", "y");
      confirmAll(doc, 2, "p1", "p2");
      doc.transact(() => {
        const { stops } = tripMaps(doc);
        stops.set("x", { day: 1, order: "a1" });
        stops.set("y", { day: 1, order: "a1" });
      });
    });
    moveStop(a, "p1", 1, "x", "y", ORIGIN);
    moveStop(b, "p2", 1, "x", "y", ORIGIN);
    sync(a, b);

    const list = dayList(a, 1);
    expect(list[0]).toBe("x");
    expect(list.at(-1)).toBe("y");
    expect([...list].sort()).toEqual(["p1", "p2", "x", "y"]);
    expect(dayList(b, 1)).toEqual(list);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("같은 Day에 남은 낡은 항목은 이웃으로도 다시 짓기로도 보지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p2", "old", "stay")(doc);
    confirmAll(doc, 1, "p1", "p2", "stay");
    setPinCategory(doc, "stay", "lodging", ORIGIN);
    doc.transact(() => {
      const { stops } = tripMaps(doc);
      stops.set("p1", { day: 1, order: "a1" });
      stops.set("p2", { day: 1, order: "a1" });
      // 후보 핀의 낡은 항목과 숙소 핀의 항목이 같은 키로 남아 있다.
      stops.set("old", { day: 1, order: "a1" });
      stops.set("stay", { day: 1, order: "a1" });
    });
    confirmPin(doc, "p2", null, ctx());
    confirmPin(doc, "p2", 1, ctx());
    expect(dayList(doc, 1)).toEqual(["p1", "p2"]);

    moveStop(doc, "p2", 1, null, "p1", ORIGIN);
    expect(dayList(doc, 1)).toEqual(["p2", "p1"]);
    expect(stopsOf(doc).old).toEqual({ day: 1, order: "a1" });
    expect(stopsOf(doc).stay).toEqual({ day: 1, order: "a1" });

    // 낡은 항목의 핀을 다시 확정하면 맨 뒤로 간다.
    confirmPin(doc, "old", 1, ctx());
    expect(dayList(doc, 1)).toEqual(["p2", "p1", "old"]);
  });

  it("옮기는 사이 남이 Day를 빼거나 다시 확정해도 한 자리에만 남고 두 문서가 같다", () => {
    const setupDocs = () =>
      twoDocs((doc) => {
        withPins("p1", "p2", "p3")(doc);
        confirmAll(doc, 1, "p1", "p2", "p3");
      });

    const [a, b] = setupDocs();
    moveStop(a, "p3", 1, null, "p1", ORIGIN);
    setPinDay(b, "p3", null, ORIGIN);
    sync(a, b);
    const route = readRoute(a, DAYS);
    const placed = [...route.days.values()].flat().concat(route.unscheduled);
    expect(placed.filter((id) => id === "p3")).toEqual(["p3"]);
    expect(readRoute(b, DAYS)).toEqual(route);
    expect(snapshot(a)).toEqual(snapshot(b));

    const [c, d] = setupDocs();
    moveStop(c, "p3", 1, null, "p1", ORIGIN);
    confirmPin(d, "p3", 2, ctx("u2"));
    sync(c, d);
    const again = readRoute(c, DAYS);
    expect([...again.days.values()].flat().filter((id) => id === "p3")).toEqual(
      ["p3"],
    );
    expect(readRoute(d, DAYS)).toEqual(again);
    expect(snapshot(c)).toEqual(snapshot(d));
  });

  it("다시 지은 남의 항목을 그사이 남이 옮겼으면 되돌려도 그 값을 덮지 않는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("x", "y", "p", "q")(doc);
      confirmAll(doc, 1, "x", "y");
      confirmAll(doc, 2, "p", "q");
      doc.transact(() => {
        const { stops } = tripMaps(doc);
        stops.set("x", { day: 1, order: "a1" });
        stops.set("y", { day: 1, order: "a1" });
      });
    });
    const undo = createTripUndo(a);
    // A가 x와 y 사이에 p를 넣느라 y의 키를 다시 짓는다.
    moveStop(a, "p", 1, "x", "y", undo.origin);
    sync(a, b);
    // B가 y를 Day 2로 옮긴다.
    moveStop(b, "y", 2, "q", null, ORIGIN);
    sync(a, b);
    const yByB: unknown = stopsOf(a).y;

    expect(undo.undo()).toBe(true);
    sync(a, b);
    expect(stopsOf(a).y).toEqual(yByB);
    expect([...dayList(a, 2)].sort()).toEqual(["p", "q", "y"]);
    expect(dayList(a, 1)).toEqual(["x"]);
    expect(snapshot(a)).toEqual(snapshot(b));
  });
});

describe("보드에서 놓기 (결정 0038)", () => {
  it("후보를 두 이웃 사이에 놓으면 확정과 자리를 한 트랜잭션에서 쓰고, 되돌리기 한 번에 후보로 돌아간다", () => {
    const doc = new Y.Doc();
    withPins("a", "b", "c")(doc);
    confirmPin(doc, "a", 1, ctx());
    confirmPin(doc, "b", 1, ctx());
    const undo = createTripUndo(doc);
    const updates = vi.fn();
    doc.on("update", updates);

    const mine = { participantId: "u2", origin: undo.origin, now: () => 500 };
    expect(placePin(doc, "c", 1, "a", "b", mine)).toBe(true);
    expect(updates).toHaveBeenCalledTimes(1);
    expect(dayList(doc, 1)).toEqual(["a", "c", "b"]);
    expect(readPin(doc, "c")?.confirmed).toEqual({ by: "u2", at: 500 });

    expect(undo.undo()).toBe(true);
    expect(dayList(doc, 1)).toEqual(["a", "b"]);
    expect(readPin(doc, "c")?.confirmed).toBeUndefined();
    expect(undo.canUndo()).toBe(false);
  });

  it("빈 Day와 맨 앞에도 놓는다. 후보에 남은 낡은 항목의 자리는 다시 쓰지 않는다", () => {
    const doc = new Y.Doc();
    withPins("a", "b")(doc);
    expect(placePin(doc, "a", 2, null, null, ctx())).toBe(true);
    expect(dayList(doc, 2)).toEqual(["a"]);
    // b는 후보인데 Day 2 맨 뒤쪽 항목이 남아 있다.
    tripMaps(doc).stops.set("b", { day: 2, order: "a5" });
    expect(placePin(doc, "b", 2, null, "a", ctx())).toBe(true);
    expect(dayList(doc, 2)).toEqual(["b", "a"]);
  });

  it("이미 확정한 핀이면 자리만 옮기고 확정한 사람을 지킨다", () => {
    const doc = new Y.Doc();
    withPins("a", "b")(doc);
    confirmPin(doc, "a", 1, ctx("u1", 100));
    confirmPin(doc, "b", null, ctx("u1", 100));
    expect(placePin(doc, "b", 1, null, "a", ctx("u2", 900))).toBe(true);
    expect(dayList(doc, 1)).toEqual(["b", "a"]);
    expect(readPin(doc, "b")?.confirmed).toEqual({ by: "u1", at: 100 });
  });

  it("숙소 핀과 없는 핀은 false고 아무것도 쓰지 않는다. 틀린 Day는 던진다", () => {
    const doc = new Y.Doc();
    withPins("a")(doc);
    setPinCategory(doc, "a", "lodging", ORIGIN);
    const before = snapshot(doc);
    expect(placePin(doc, "a", 1, null, null, ctx())).toBe(false);
    expect(placePin(doc, "none", 1, null, null, ctx())).toBe(false);
    expect(snapshot(doc)).toEqual(before);
    expect(() => placePin(doc, "a", 0, null, null, ctx())).toThrow(RangeError);
  });

  it("같은 후보를 두 사람이 동시에 다른 Day에 놓아도 한 칸에만 있고 두 문서가 같다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("x", "one", "two")(doc);
      confirmPin(doc, "one", 1, ctx());
      confirmPin(doc, "two", 2, ctx());
    });
    placePin(a, "x", 1, null, "one", ctx("u1"));
    placePin(b, "x", 2, "two", null, ctx("u2"));
    sync(a, b);

    expect(snapshot(a)).toEqual(snapshot(b));
    const route = readRoute(a, DAYS);
    expect([...route.days.values()].flat().sort()).toEqual(["one", "two", "x"]);
    expect(route).toEqual(readRoute(b, DAYS));
    expect(readPin(a, "x")?.confirmed).toBeDefined();
  });

  it("서로 다른 후보를 같은 자리에 동시에 놓으면 둘 다 들어가고 순서가 같다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("first", "last", "x", "y")(doc);
      confirmPin(doc, "first", 1, ctx());
      confirmPin(doc, "last", 1, ctx());
    });
    placePin(a, "x", 1, "first", "last", ctx("u1"));
    placePin(b, "y", 1, "first", "last", ctx("u2"));
    sync(a, b);

    expect(snapshot(a)).toEqual(snapshot(b));
    expect(dayList(a, 1)).toEqual(["first", "x", "y", "last"]);
    expect(dayList(b, 1)).toEqual(dayList(a, 1));
  });

  it("후보를 놓는 사이 남이 그 핀을 지우거나 숙소로 바꾸면 동선에 나오지 않는다", () => {
    const [a, b] = twoDocs(withPins("gone", "stay"));
    placePin(a, "gone", 1, null, null, ctx("u1"));
    placePin(a, "stay", 1, "gone", null, ctx("u1"));
    deletePin(b, "gone", { participantId: "u1", origin: ORIGIN });
    setPinCategory(b, "stay", "lodging", ORIGIN);
    sync(a, b);

    expect(snapshot(a)).toEqual(snapshot(b));
    expect(dayList(a, 1)).toEqual([]);
    expect(dayList(b, 1)).toEqual([]);
  });

  it("후보를 놓는 사이 남이 나중에 정하기로 확정해도 놓은 Day가 남는다", () => {
    const [a, b] = twoDocs(withPins("x"));
    placePin(a, "x", 2, null, null, ctx("u1"));
    confirmPin(b, "x", null, ctx("u2"));
    sync(a, b);

    expect(snapshot(a)).toEqual(snapshot(b));
    expect(dayList(a, 2)).toEqual(["x"]);
  });
});

describe("observeRoute", () => {
  it("남의 확정, Day 바꾸기, 카테고리 바꾸기를 알린다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    const listener = vi.fn();
    const stop = observeRoute(a, listener);

    confirmPin(b, "p1", 1, ctx("u2"));
    sync(a, b);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    setPinDay(b, "p1", 2, ORIGIN);
    sync(a, b);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    setPinCategory(b, "p1", "lodging", ORIGIN);
    sync(a, b);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    stop();
    unconfirmPin(a, "p1", ORIGIN);
    expect(listener).not.toHaveBeenCalled();
  });
});
