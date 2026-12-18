import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { createDroppedPin, deletePin } from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo } from "./undo";
import {
  observeVotes,
  readPinVoters,
  readVotes,
  unvote,
  vote,
  voteKey,
} from "./votes";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const ORIGIN = Symbol("test");

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

function withPins(...ids: string[]): (doc: Y.Doc) => void {
  return (doc) => {
    for (const id of ids) {
      createDroppedPin(
        doc,
        { position: SEOUL },
        { participantId: "u1", origin: ORIGIN, newId: () => id },
      );
    }
  };
}

function twoDocs(setup: (doc: Y.Doc) => void): [Y.Doc, Y.Doc] {
  const a = new Y.Doc();
  const b = new Y.Doc();
  setup(a);
  sync(a, b);
  return [a, b];
}

const votesOf = (doc: Y.Doc) => tripMaps(doc).votes.toJSON();

describe("투표", () => {
  it("키는 {핀 id}:{참여자 id}이고 값은 투표 시각이다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    expect(vote(doc, "p1", "u2", ORIGIN, () => 5)).toBe(true);

    expect(votesOf(doc)).toEqual({ "p1:u2": 5 });
    expect(voteKey("p1", "u2")).toBe("p1:u2");
    expect(readPinVoters(doc, "p1")).toEqual([{ participantId: "u2", at: 5 }]);
  });

  it("두 번 눌러도 한 표이고, 처음 시각을 지킨다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    vote(doc, "p1", "u2", ORIGIN, () => 5);
    const update = vi.fn();
    doc.on("update", update);

    expect(vote(doc, "p1", "u2", ORIGIN, () => 9)).toBe(true);
    expect(update).not.toHaveBeenCalled();
    expect(votesOf(doc)).toEqual({ "p1:u2": 5 });
  });

  it("취소하면 키를 지운다. 표가 없으면 아무것도 쓰지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    vote(doc, "p1", "u2", ORIGIN);

    expect(unvote(doc, "p1", "u2", ORIGIN)).toBe(true);
    expect(votesOf(doc)).toEqual({});
    expect(unvote(doc, "p1", "u2", ORIGIN)).toBe(false);
  });

  it("없는 핀에는 투표하지 않는다", () => {
    const doc = new Y.Doc();
    expect(vote(doc, "nope", "u2", ORIGIN)).toBe(false);
    expect(votesOf(doc)).toEqual({});
  });

  it("빈 id나 `:`가 든 id는 던진다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    expect(() => vote(doc, "p1", "", ORIGIN)).toThrow(RangeError);
    expect(() => vote(doc, "p1", "a:b", ORIGIN)).toThrow(RangeError);
    expect(() => unvote(doc, "a:b", "u1", ORIGIN)).toThrow(RangeError);
  });

  it("투표 하나는 트랜잭션 하나라서 되돌리기 한 단계다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    const undo = createTripUndo(doc);
    vote(doc, "p1", "u1", undo.origin);
    vote(doc, "p1", "u1", undo.origin);

    expect(undo.undo()).toBe(true);
    expect(votesOf(doc)).toEqual({});
    expect(undo.canUndo()).toBe(false);
  });
});

describe("표 읽기", () => {
  it("먼저 투표한 사람부터 센다. p1의 표에 p10의 표가 섞이지 않는다", () => {
    const doc = new Y.Doc();
    withPins("p1", "p10")(doc);
    vote(doc, "p1", "u3", ORIGIN, () => 3);
    vote(doc, "p1", "u2", ORIGIN, () => 1);
    vote(doc, "p10", "u1", ORIGIN, () => 2);

    const votes = readVotes(doc);
    expect(votes.get("p1")?.map((v) => v.participantId)).toEqual(["u2", "u3"]);
    expect(votes.get("p10")?.map((v) => v.participantId)).toEqual(["u1"]);
  });

  it("없는 핀의 표(고아)와 틀린 키는 세지 않는다. 시각이 틀리면 null로 센다", () => {
    const doc = new Y.Doc();
    withPins("p1")(doc);
    doc.transact(() => {
      const { votes } = tripMaps(doc);
      votes.set("gone:u1", 1);
      votes.set("p1", 1);
      votes.set("p1:", 1);
      votes.set(":u1", 1);
      votes.set("p1:u1:x", 1);
      votes.set("p1:u2", "어제");
    });

    expect([...readVotes(doc).entries()]).toEqual([
      ["p1", [{ participantId: "u2", at: null }]],
    ]);
  });
});

describe("동시에 투표", () => {
  it("표가 없는 핀에 두 사람이 동시에 첫 표를 눌러도 두 표가 남는다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    vote(a, "p1", "u1", ORIGIN, () => 1);
    vote(b, "p1", "u2", ORIGIN, () => 2);
    sync(a, b);

    expect(readPinVoters(a, "p1").map((v) => v.participantId)).toEqual([
      "u1",
      "u2",
    ]);
    expect(votesOf(a)).toEqual(votesOf(b));
  });

  it("한 사람이 두 기기로 동시에 눌러도 한 표다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    vote(a, "p1", "u1", ORIGIN, () => 1);
    vote(b, "p1", "u1", ORIGIN, () => 2);
    sync(a, b);

    expect(readPinVoters(a, "p1")).toHaveLength(1);
    expect(votesOf(a)).toEqual(votesOf(b));
  });

  it("한 기기가 취소하는 동안 표를 보고 있던 다른 기기가 다시 누르면 취소가 남는다", () => {
    const [a, b] = twoDocs((doc) => {
      withPins("p1")(doc);
      vote(doc, "p1", "u1", ORIGIN, () => 1);
    });
    unvote(a, "p1", "u1", ORIGIN);
    // b는 아직 표를 보고 있어서 다시 쓰지 않는다. 남는 것은 처음 표다.
    vote(b, "p1", "u1", ORIGIN, () => 2);
    sync(a, b);

    expect(votesOf(a)).toEqual({});
    expect(votesOf(a)).toEqual(votesOf(b));
  });

  it("핀을 지우는 동안 남이 투표하면 표가 고아로 남고 세지 않는다", () => {
    const [a, b] = twoDocs(withPins("p1"));
    deletePin(a, "p1", { participantId: "u1", origin: ORIGIN });
    vote(b, "p1", "u2", ORIGIN, () => 1);
    sync(a, b);

    expect(votesOf(a)).toEqual({ "p1:u2": 1 });
    expect(readVotes(a).size).toBe(0);
    expect(votesOf(a)).toEqual(votesOf(b));
  });
});

describe("observeVotes", () => {
  it("남의 표와 핀 지우기를 알린다", () => {
    const [a, b] = twoDocs(withPins("p1", "p2"));
    const listener = vi.fn();
    const stop = observeVotes(a, listener);

    vote(b, "p1", "u2", ORIGIN);
    sync(a, b);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    deletePin(b, "p2", { participantId: "u1", origin: ORIGIN });
    sync(a, b);
    expect(listener).toHaveBeenCalled();

    listener.mockClear();
    stop();
    vote(a, "p1", "u1", ORIGIN);
    expect(listener).not.toHaveBeenCalled();
  });
});
