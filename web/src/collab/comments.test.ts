import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  addComment,
  canDeleteComment,
  cleanComment,
  COMMENT_TEXT_MAX,
  deleteComment,
  observeComments,
  readComments,
  TRIP_COMMENTS_MAX,
} from "./comments";
import { createDroppedPin, deletePin, readPin } from "./pins";
import { tripMaps } from "./tripDoc";
import { createTripUndo, type TripUndo } from "./undo";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const REMOTE = Symbol("remote");

const undos: TripUndo[] = [];
afterEach(() => {
  undos.splice(0).forEach((undo) => undo.destroy());
});

/** 기기 하나. `say`의 댓글 id는 사람이 읽기 쉬운 값으로 준다 */
function device(me: string) {
  const doc = new Y.Doc();
  const undo = createTripUndo(doc);
  undos.push(undo);
  return {
    doc,
    undo,
    pin: (id: string) =>
      createDroppedPin(
        doc,
        { position: SEOUL },
        {
          participantId: me,
          origin: undo.origin,
          now: () => 1,
          newId: () => id,
        },
      ),
    say: (pinId: string, id: string, at = 1000) =>
      addComment(doc, pinId, `${me}의 말 ${id}`, {
        participantId: me,
        now: () => at,
        newId: () => id,
      }),
    erase: (pinId: string, id: string) =>
      deleteComment(doc, pinId, id, undo.origin),
    ids: (pinId: string) =>
      (readComments(doc).get(pinId) ?? []).map((c) => c.id),
  };
}

type Device = ReturnType<typeof device>;

function sync(...devices: Device[]): void {
  for (const from of devices) {
    for (const to of devices) {
      if (from !== to) {
        Y.applyUpdate(
          to.doc,
          Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)),
          REMOTE,
        );
      }
    }
  }
}

const raw = (d: Device) => tripMaps(d.doc).comments.toJSON();

/** a와 b가 a가 만든 핀 p1을 함께 본다 */
function pair(): [Device, Device] {
  const a = device("u1");
  const b = device("u2");
  a.pin("p1");
  sync(a, b);
  return [a, b];
}

describe("댓글 쓰기와 읽기", () => {
  it("키는 {핀 id}:{댓글 id}이고 값은 쓴 사람, 시각, 글 한 값이다", () => {
    const [a] = pair();
    expect(
      addComment(a.doc, "p1", "  여긴 주차가\n안 돼  ", {
        participantId: "u1",
        now: () => 5,
        newId: () => "c1",
      }),
    ).toBe("added");
    expect(raw(a)).toEqual({
      "p1:c1": { by: "u1", at: 5, text: "여긴 주차가 안 돼" },
    });
    expect(readComments(a.doc).get("p1")).toEqual([
      {
        id: "c1",
        pinId: "p1",
        by: "u1",
        at: 5,
        text: "여긴 주차가 안 돼",
        mentions: [],
      },
    ]);
  });

  it("빈 글, 긴 글, 빈 참여자는 던진다. 200자는 받는다", () => {
    const [a] = pair();
    const ctx = { participantId: "u1" };
    expect(() => addComment(a.doc, "p1", " \n ", ctx)).toThrow(RangeError);
    expect(() =>
      addComment(a.doc, "p1", "가".repeat(COMMENT_TEXT_MAX + 1), ctx),
    ).toThrow(RangeError);
    expect(() => addComment(a.doc, "p1", "말", { participantId: "" })).toThrow(
      RangeError,
    );
    expect(raw(a)).toEqual({});
    expect(
      addComment(a.doc, "p1", ` ${"가".repeat(COMMENT_TEXT_MAX)} `, ctx),
    ).toBe("added");
    expect(cleanComment("a\r\n\r\n b")).toBe("a b");
  });

  it("없는 핀에는 쓰지 않는다", () => {
    const [a] = pair();
    expect(a.say("gone", "c1")).toBe("no-pin");
    expect(raw(a)).toEqual({});
  });

  it("여행의 댓글이 상한에 닿으면 쓰지 않는다. 하나 지우면 다시 쓴다", () => {
    const [a] = pair();
    a.doc.transact(() => {
      for (let i = 0; i < TRIP_COMMENTS_MAX; i += 1) {
        tripMaps(a.doc).comments.set(`p1:x${i}`, {
          by: "u1",
          at: i,
          text: "말",
        });
      }
    });
    expect(a.say("p1", "c1")).toBe("full");
    expect(a.erase("p1", "x0")).toBe(true);
    expect(a.say("p1", "c1")).toBe("added");
  });

  it("틀린 키와 글이 없는 값은 빼고, 쓴 사람과 시각은 틀린 칸만 null이다", () => {
    const [a] = pair();
    a.doc.transact(() => {
      const { comments } = tripMaps(a.doc);
      comments.set("p1", { by: "u1", at: 1, text: "키가 틀림" });
      comments.set("p1:a:b", { by: "u1", at: 1, text: "키가 틀림" });
      comments.set("p1:", { by: "u1", at: 1, text: "키가 틀림" });
      comments.set("p1:c0", "글");
      comments.set("p1:c1", { by: "u1", at: 1, text: "  " });
      comments.set("p1:c2", new Y.Map([["text", "맵"]]));
      comments.set("p1:c3", { by: "u1", at: 3, text: "멀쩡함" });
      comments.set("p1:c4", { by: 7, at: "x", text: "누구지" });
      comments.set("p1:c5", { by: "u1", at: 1e300, text: "먼 앞날" });
      comments.set("nope:c6", { by: "u1", at: 1, text: "없는 핀" });
    });
    expect([...readComments(a.doc)]).toEqual([
      [
        "p1",
        [
          {
            id: "c4",
            pinId: "p1",
            by: null,
            at: null,
            text: "누구지",
            mentions: [],
          },
          {
            id: "c5",
            pinId: "p1",
            by: "u1",
            at: null,
            text: "먼 앞날",
            mentions: [],
          },
          {
            id: "c3",
            pinId: "p1",
            by: "u1",
            at: 3,
            text: "멀쩡함",
            mentions: [],
          },
        ],
      ],
    ]);
  });

  it("내 댓글은 내가, 남의 댓글은 만든 사람만 지운다", () => {
    const comment = {
      id: "c",
      pinId: "p",
      by: "u1",
      at: 1,
      text: "말",
      mentions: [],
    };
    expect(canDeleteComment(comment, "u1", false)).toBe(true);
    expect(canDeleteComment(comment, "u2", false)).toBe(false);
    expect(canDeleteComment(comment, "u2", true)).toBe(true);
    expect(canDeleteComment({ ...comment, by: null }, "u2", false)).toBe(false);
  });

  it("댓글이나 핀이 바뀌면 알린다", () => {
    const [a] = pair();
    const listener = vi.fn();
    const stop = observeComments(a.doc, listener);
    a.say("p1", "c1");
    expect(listener).toHaveBeenCalledTimes(1);
    a.pin("p2");
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    a.say("p1", "c2");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("댓글 순서", () => {
  it("시계가 느린 기기의 답도 본 댓글 아래에 온다", () => {
    const [a, b] = pair();
    a.say("p1", "z-first", 10_000);
    sync(a, b);
    b.say("p1", "a-reply", 2_000);
    sync(a, b);
    expect(a.ids("p1")).toEqual(["z-first", "a-reply"]);
    expect(raw(a)["p1:a-reply"]).toMatchObject({ at: 10_001 });
    expect(raw(a)).toEqual(raw(b));
  });

  it("시계가 크게 앞선 댓글 뒤에 써도 순서를 지킨다. 다른 핀은 물들지 않는다", () => {
    const [a, b] = pair();
    a.pin("p2");
    a.say("p1", "c1", 9_000_000);
    sync(a, b);
    b.say("p1", "b1", 1_000);
    b.say("p1", "a1", 1_001);
    b.say("p2", "b2", 1_000);
    expect(b.ids("p1")).toEqual(["c1", "b1", "a1"]);
    expect(raw(b)["p2:b2"]).toMatchObject({ at: 1_000 });
  });

  it("가장 큰 시각 뒤에도 읽을 수 있는 시각으로 쓴다. 이때만 순서는 id로 정해진다", () => {
    const [a] = pair();
    a.doc.transact(() =>
      tripMaps(a.doc).comments.set("p1:c0", {
        by: "u1",
        at: 8.64e15,
        text: "끝",
      }),
    );
    a.say("p1", "c1");
    expect(raw(a)["p1:c1"]).toMatchObject({ at: 8.64e15 });
    expect(readComments(a.doc).get("p1")).toHaveLength(2);
  });

  it("끊긴 채 쓴 댓글은 쓴 시각 자리에 들어간다. 시각이 같으면 id 순서다", () => {
    const [a, b] = pair();
    a.say("p1", "c1", 1_000);
    a.say("p1", "c3", 3_000);
    b.say("p1", "c2", 2_000);
    b.say("p1", "c0", 3_000);
    sync(a, b);
    expect(a.ids("p1")).toEqual(["c1", "c2", "c0", "c3"]);
    expect(b.ids("p1")).toEqual(a.ids("p1"));
  });
});

describe("댓글 동시 편집", () => {
  it("둘이 같은 핀에 첫 댓글을 동시에 써도 둘 다 남는다", () => {
    const [a, b] = pair();
    a.say("p1", "c1", 1);
    b.say("p1", "c2", 2);
    sync(a, b);
    expect(a.ids("p1")).toEqual(["c1", "c2"]);
    expect(raw(a)).toEqual(raw(b));
  });

  it("둘이 같은 댓글을 지우면 지워지고, 한 사람이 되돌리면 돌아온다", () => {
    const [a, b] = pair();
    a.say("p1", "c1");
    sync(a, b);
    a.erase("p1", "c1");
    b.erase("p1", "c1");
    sync(a, b);
    expect(a.ids("p1")).toEqual([]);

    expect(a.undo.undo()).toBe(true);
    sync(a, b);
    expect(a.ids("p1")).toEqual(["c1"]);
    expect(raw(a)).toEqual(raw(b));
  });

  it("남이 이미 지운 댓글을 지우면 아무것도 쓰지 않는다", () => {
    const [a, b] = pair();
    a.say("p1", "c1");
    sync(a, b);
    a.erase("p1", "c1");
    sync(a, b);
    expect(b.erase("p1", "c1")).toBe(false);
    expect(b.undo.canUndo()).toBe(false);
  });

  it("핀을 지우는 동안 남이 쓴 댓글은 숨고, 되돌리면 전 댓글과 함께 보인다", () => {
    const [a, b] = pair();
    a.say("p1", "c1", 1);
    b.say("p1", "c2", 2);
    sync(a, b);
    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    expect(raw(a)).toEqual({});
    b.say("p1", "c3", 3);
    sync(a, b);
    expect(readComments(a.doc).size).toBe(0);
    expect(Object.keys(raw(a))).toEqual(["p1:c3"]);

    expect(a.undo.undo()).toBe(true);
    sync(a, b);
    expect(a.ids("p1")).toEqual(["c1", "c2", "c3"]);
    expect(b.ids("p1")).toEqual(["c1", "c2", "c3"]);
    expect(raw(a)).toEqual(raw(b));
  });

  it("핀을 지우는 동안 남이 자기 댓글을 지웠어도, 되돌리면 그 댓글이 돌아온다(받아들인 한계)", () => {
    const [a, b] = pair();
    b.say("p1", "c1");
    sync(a, b);
    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    b.erase("p1", "c1");
    sync(a, b);
    a.undo.undo();
    sync(a, b);
    expect(b.ids("p1")).toEqual(["c1"]);
    expect(raw(a)).toEqual(raw(b));
    expect(b.erase("p1", "c1")).toBe(true);
  });

  it("핀 만들기를 되돌리면 남의 댓글이 숨고, 다시 하면 보인다", () => {
    const [a, b] = pair();
    a.pin("p2");
    sync(a, b);
    b.say("p2", "c1");
    sync(a, b);
    a.undo.undo();
    sync(a, b);
    expect(readPin(b.doc, "p2")).toBeNull();
    expect(readComments(b.doc).size).toBe(0);
    a.undo.redo();
    sync(a, b);
    expect(b.ids("p2")).toEqual(["c1"]);
    expect(raw(a)).toEqual(raw(b));
  });

  it("핀 지우기를 다시 하면 그사이 쓴 댓글도 숨고, 되돌리면 보인다(받아들인 한계)", () => {
    const [a, b] = pair();
    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    a.undo.undo();
    sync(a, b);
    a.say("p1", "c1", 1);
    b.say("p1", "c2", 2);
    sync(a, b);
    expect(a.undo.redo()).toBe(true);
    sync(a, b);
    expect(readComments(b.doc).size).toBe(0);
    expect(a.undo.undo()).toBe(true);
    sync(a, b);
    expect(b.ids("p1")).toEqual(["c1", "c2"]);
    expect(raw(a)).toEqual(raw(b));
  });

  it("댓글을 지운 뒤 남이 핀을 지웠으면, 되돌려도 보이지 않는다", () => {
    const [a, b] = pair();
    a.say("p1", "c1");
    sync(a, b);
    a.erase("p1", "c1");
    sync(a, b);
    deletePin(b.doc, "p1", { participantId: "u1", origin: b.undo.origin });
    sync(a, b);
    a.undo.undo();
    sync(a, b);
    expect(readComments(a.doc).size).toBe(0);
    expect(raw(a)).toEqual(raw(b));
  });

  it("상한 근처에서 둘이 동시에 쓰면 조금 넘고, 넘은 댓글도 모두 읽는다", () => {
    const [a, b] = pair();
    a.doc.transact(() => {
      for (let i = 1; i < TRIP_COMMENTS_MAX; i += 1) {
        tripMaps(a.doc).comments.set(`p1:x${i}`, {
          by: "u1",
          at: i,
          text: "말",
        });
      }
    });
    sync(a, b);
    expect(a.say("p1", "c1")).toBe("added");
    expect(b.say("p1", "c2")).toBe("added");
    sync(a, b);
    expect(b.ids("p1")).toHaveLength(TRIP_COMMENTS_MAX + 1);
    expect(raw(a)).toEqual(raw(b));
    expect(a.say("p1", "c3")).toBe("full");
  });

  it("핀을 지우면 이름이 이어지는 다른 핀의 댓글은 남는다", () => {
    const [a] = pair();
    a.pin("p10");
    a.say("p1", "c1");
    a.say("p10", "c2");
    deletePin(a.doc, "p1", { participantId: "u1", origin: a.undo.origin });
    expect(Object.keys(raw(a))).toEqual(["p10:c2"]);
  });
});

describe("댓글과 되돌리기", () => {
  it("쓴 댓글은 되돌리기로 사라지지 않는다. 앞의 다른 동작이 되돌려진다", () => {
    const a = device("u1");
    a.pin("p1");
    a.pin("p2");
    a.say("p1", "c1");
    expect(a.undo.undo()).toBe(true);
    expect(readPin(a.doc, "p2")).toBeNull();
    expect(a.ids("p1")).toEqual(["c1"]);
  });

  it("댓글을 써도 다시 하기가 사라지지 않는다", () => {
    const a = device("u1");
    a.pin("p1");
    a.pin("p2");
    a.undo.undo();
    a.say("p1", "c1");
    expect(a.undo.redo()).toBe(true);
    expect(readPin(a.doc, "p2")).not.toBeNull();
    expect(a.ids("p1")).toEqual(["c1"]);
  });

  it("지우기는 되돌릴 수 있고, 쓴 사람과 시각이 그대로다", () => {
    const [a, b] = pair();
    b.say("p1", "c1", 7);
    sync(a, b);
    const before = raw(a);
    a.erase("p1", "c1");
    a.undo.undo();
    expect(raw(a)).toEqual(before);
    a.undo.redo();
    expect(raw(a)).toEqual({});
  });
});
