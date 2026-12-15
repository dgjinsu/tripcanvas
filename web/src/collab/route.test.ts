import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { createDroppedPin, deletePin, readPin, setPinCategory } from "./pins";
import {
  confirmPin,
  observeRoute,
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
    deletePin(a, "p1", ORIGIN);
    confirmPin(b, "p1", 1, ctx("u2"));
    sync(a, b);

    expect(readPin(a, "p1")).toBeNull();
    expect(readRoute(a, DAYS).days.size).toBe(0);
    expect(snapshot(a)).toEqual(snapshot(b));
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
