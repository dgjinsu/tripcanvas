import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  addComment,
  COMMENT_TEXT_MAX,
  deleteComment,
  readComments,
} from "./comments";
import {
  activeMention,
  commentLength,
  decodeMentions,
  encodeMentions,
  insertMention,
  mentionCandidates,
  mentionedIds,
  MENTIONS_MAX,
  mentionText,
  mentionToken,
  splitMentions,
} from "./mentions";
import { createDroppedPin } from "./pins";
import { tripMaps } from "./tripDoc";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const REMOTE = Symbol("remote");
const MINJI = "0195f7a2-0000-7000-8000-000000000001";
const JUNHO = "0195f7a2-0000-7000-8000-000000000002";
const names: Record<string, string> = { [MINJI]: "민지", [JUNHO]: "준호" };
const nameOf = (id: string) => names[id] ?? null;

describe("부르는 표시 읽기", () => {
  it("글과 부른 사람으로 나눈다", () => {
    const text = `${mentionToken(MINJI)} 여기 어때? ${mentionToken(JUNHO)}도`;
    expect(splitMentions(text)).toEqual([
      { kind: "mention", id: MINJI },
      { kind: "text", text: " 여기 어때? " },
      { kind: "mention", id: JUNHO },
      { kind: "text", text: "도" },
    ]);
    expect(mentionText(text, nameOf)).toBe("@민지 여기 어때? @준호도");
  });

  it("같은 사람을 두 번 불러도 id는 한 번이다", () => {
    const text = `${mentionToken(MINJI)} ${mentionToken(JUNHO)} ${mentionToken(MINJI)}`;
    expect(mentionedIds(text)).toEqual([MINJI, JUNHO]);
  });

  it("모르는 사람은 알 수 없는 사람이다", () => {
    expect(mentionText(`${mentionToken("gone")}!`, nameOf)).toBe(
      "@알 수 없는 사람!",
    );
  });

  it("틀린 표시는 글로 둔다", () => {
    for (const text of ["<@>", "<@a b>", "<@한글>", `<@${"a".repeat(65)}>`]) {
      expect(splitMentions(text)).toEqual([{ kind: "text", text }]);
    }
  });

  it("부른 사람은 길이를 한 글자로 센다", () => {
    expect(commentLength(`${mentionToken(MINJI)} 안녕`)).toBe(4);
  });
});

describe("입력칸 글과 문서 글 바꾸기", () => {
  it("고른 사람의 @이름만 부르는 표시가 된다", () => {
    const picks = [{ id: MINJI, name: "민지" }];
    expect(encodeMentions("@민지 @준호 봐줘", picks)).toBe(
      `${mentionToken(MINJI)} @준호 봐줘`,
    );
  });

  it("조사가 붙어도 부르고, 글자 뒤의 @는 부르지 않는다", () => {
    const picks = [{ id: MINJI, name: "민지" }];
    expect(encodeMentions("@민지야 a@민지", picks)).toBe(
      `${mentionToken(MINJI)}야 a@민지`,
    );
  });

  it("이름을 고쳐서 @이름이 없으면 부르지 않는다", () => {
    expect(encodeMentions("@민 봐줘", [{ id: MINJI, name: "민지" }])).toBe(
      "@민 봐줘",
    );
  });

  it("긴 이름부터 맞춘다", () => {
    const picks = [
      { id: "a", name: "민" },
      { id: "b", name: "민지" },
    ];
    expect(encodeMentions("@민지 @민", picks)).toBe("<@b> <@a>");
  });

  it("이름이 같은 두 사람은 고른 순서대로 맞춘다", () => {
    const picks = [
      { id: "a", name: "민지" },
      { id: "b", name: "민지" },
    ];
    expect(encodeMentions("@민지 @민지", picks)).toBe("<@a> <@b>");
  });

  it("손으로 친 <@…>는 부르는 표시가 되지 않는다", () => {
    const encoded = encodeMentions(`<@${MINJI}>`, []);
    expect(mentionedIds(encoded)).toEqual([]);
    expect(encoded).toBe(`<＠${MINJI}>`);
  });

  it("되돌리면 같은 글과 고른 사람이 나온다", () => {
    const picks = [
      { id: MINJI, name: "민지" },
      { id: JUNHO, name: "준호" },
    ];
    const text = "@민지 @준호 같이 가요";
    const stored = encodeMentions(text, picks);
    expect(decodeMentions(stored, nameOf)).toEqual({ text, picks });
    const back = decodeMentions(stored, nameOf);
    expect(encodeMentions(back.text, back.picks)).toBe(stored);
  });

  it("이름이 바뀌면 바뀐 이름으로 보인다", () => {
    const stored = encodeMentions("@민지 안녕", [{ id: MINJI, name: "민지" }]);
    expect(mentionText(stored, (id) => (id === MINJI ? "민지2" : null))).toBe(
      "@민지2 안녕",
    );
  });
});

describe("@ 고르기", () => {
  it("커서 앞에서 치는 @…를 찾는다", () => {
    expect(activeMention("안녕 @민", 5)).toEqual({ start: 3, query: "민" });
    expect(activeMention("@", 1)).toEqual({ start: 0, query: "" });
    expect(activeMention("안녕 @민 지", 7)).toBeNull();
    expect(activeMention("a@b", 3)).toBeNull();
    expect(activeMention("안녕", 2)).toBeNull();
    expect(activeMention(`@${"가".repeat(21)}`, 22)).toBeNull();
  });

  it("고른 이름으로 바꾸고 빈칸을 붙인다", () => {
    expect(insertMention("안녕 @민 봐", 3, 5, "민지")).toEqual({
      text: "안녕 @민지 봐",
      caret: 7,
    });
    expect(insertMention("@민", 0, 2, "민지")).toEqual({
      text: "@민지 ",
      caret: 4,
    });
  });

  it("나와 내보낸 사람은 빼고, 이름이 친 글로 시작하는 사람이 먼저다", () => {
    const people = [
      { id: "me", nickname: "민수" },
      { id: "a", nickname: "김민지" },
      { id: "b", nickname: "민호" },
      { id: "c", nickname: "민아", removed: true },
      { id: "d", nickname: "준호" },
    ];
    expect(mentionCandidates(people, "민", "me").map((p) => p.id)).toEqual([
      "b",
      "a",
    ]);
    expect(mentionCandidates(people, "", "me").map((p) => p.id)).toEqual([
      "a",
      "b",
      "d",
    ]);
  });
});

function device(me: string) {
  const doc = new Y.Doc();
  return {
    doc,
    say: (pinId: string, id: string, text: string, at: number) =>
      addComment(doc, pinId, text, {
        participantId: me,
        now: () => at,
        newId: () => id,
      }),
  };
}

function sync(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), REMOTE);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)), REMOTE);
}

function pair() {
  const a = device(MINJI);
  const b = device(JUNHO);
  createDroppedPin(
    a.doc,
    { position: SEOUL },
    {
      participantId: MINJI,
      origin: Symbol("local"),
      now: () => 1,
      newId: () => "p1",
    },
  );
  sync(a.doc, b.doc);
  return [a, b] as const;
}

describe("댓글에서 부르기", () => {
  it("부른 사람은 글 안에만 있고 새 키를 만들지 않는다", () => {
    const [a] = pair();
    const text = `${mentionToken(JUNHO)} 여기 주차 돼?`;
    expect(a.say("p1", "c1", text, 1000)).toBe("added");
    expect(tripMaps(a.doc).comments.toJSON()).toEqual({
      "p1:c1": { by: MINJI, at: 1000, text },
    });
    expect(readComments(a.doc).get("p1")?.[0]?.mentions).toEqual([JUNHO]);
  });

  it("둘이 동시에 서로를 불러도 두 댓글과 부른 사람이 모두 남는다", () => {
    const [a, b] = pair();
    a.say("p1", "c1", `${mentionToken(JUNHO)} 봐줘`, 1000);
    b.say("p1", "c2", `${mentionToken(MINJI)} 나도 봐줘`, 1000);
    sync(a.doc, b.doc);
    const read = (d: Y.Doc) =>
      (readComments(d).get("p1") ?? []).map(({ id, by, mentions }) => ({
        id,
        by,
        mentions,
      }));
    expect(read(a.doc)).toEqual([
      { id: "c1", by: MINJI, mentions: [JUNHO] },
      { id: "c2", by: JUNHO, mentions: [MINJI] },
    ]);
    expect(read(b.doc)).toEqual(read(a.doc));
    expect(tripMaps(a.doc).comments.toJSON()).toEqual(
      tripMaps(b.doc).comments.toJSON(),
    );
  });

  it("부른 댓글을 지우는 동안 남이 답해도 지운 댓글은 돌아오지 않는다", () => {
    const [a, b] = pair();
    a.say("p1", "c1", `${mentionToken(JUNHO)} 봐줘`, 1000);
    sync(a.doc, b.doc);
    deleteComment(a.doc, "p1", "c1", Symbol("local"));
    b.say("p1", "c2", `${mentionToken(MINJI)} 응`, 2000);
    sync(a.doc, b.doc);
    expect(
      readComments(a.doc)
        .get("p1")
        ?.map((c) => c.id),
    ).toEqual(["c2"]);
    expect(
      readComments(b.doc)
        .get("p1")
        ?.map((c) => c.id),
    ).toEqual(["c2"]);
    expect(tripMaps(a.doc).comments.toJSON()).toEqual(
      tripMaps(b.doc).comments.toJSON(),
    );
  });

  it("부른 사람은 한 글자로 세어 200자를 넘지 않으면 받는다", () => {
    const [a] = pair();
    const text = `${mentionToken(JUNHO)}${"가".repeat(COMMENT_TEXT_MAX - 1)}`;
    expect(a.say("p1", "c1", text, 1000)).toBe("added");
    expect(() => a.say("p1", "c2", `${text}가`, 1001)).toThrow(RangeError);
  });

  it(`${MENTIONS_MAX}번 넘게 부르면 던진다`, () => {
    const [a] = pair();
    const many = (n: number) => mentionToken(JUNHO).repeat(n);
    expect(a.say("p1", "c1", many(MENTIONS_MAX), 1000)).toBe("added");
    expect(() => a.say("p1", "c2", many(MENTIONS_MAX + 1), 1001)).toThrow(
      RangeError,
    );
  });
});
