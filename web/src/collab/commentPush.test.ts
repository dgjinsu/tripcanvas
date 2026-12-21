import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addComment } from "./comments";
import {
  commentPushRequest,
  commentPushTargets,
  pushPlaceName,
} from "./commentPush";
import { mentionToken } from "./mentions";
import {
  createDroppedPin,
  createKakaoPin,
  deletePin,
  readPin,
  type Pin,
} from "./pins";
import { createSlot } from "./slots";

const SEOUL = { lat: 37.5665, lng: 126.978 };
const ORIGIN = Symbol("test");
const REMOTE = Symbol("remote");

const MINJI = "0195a7c2-0000-7000-8000-00000000000a";
const JUNHO = "0195a7c2-0000-7000-8000-00000000000b";
const SEOYEON = "0195a7c2-0000-7000-8000-00000000000c";
const JINSU = "0195a7c2-0000-7000-8000-00000000000d";

/** 기기 하나. 참여자 한 명이 쓴다 */
function device(me: string) {
  const doc = new Y.Doc();
  return {
    doc,
    me,
    pin: (id: string) =>
      createDroppedPin(
        doc,
        { position: SEOUL },
        { participantId: me, origin: ORIGIN, now: () => 1, newId: () => id },
      ),
    say: (pinId: string, id: string, text: string, at = 1000) =>
      addComment(doc, pinId, text, {
        participantId: me,
        now: () => at,
        newId: () => id,
      }),
    targets: (pinId: string, commentId: string) =>
      commentPushTargets(doc, pinId, commentId, me),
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

describe("commentPushTargets", () => {
  it("부른 사람은 나를 불렀어요, 장소를 넣은 사람과 댓글을 쓴 사람은 새 댓글이다. 나는 빠진다", () => {
    const minji = device(MINJI);
    const junho = device(JUNHO);
    const jinsu = device(JINSU);
    minji.pin("pin-1");
    sync(minji, junho, jinsu);
    junho.say("pin-1", "c-1", "여기 주차 돼?");
    sync(minji, junho, jinsu);

    jinsu.say("pin-1", "c-2", `${mentionToken(SEOYEON)} 같이 볼래?`, 2000);

    expect(jinsu.targets("pin-1", "c-2")).toEqual({
      mentions: [SEOYEON],
      followers: [MINJI, JUNHO],
    });
  });

  it("부른 사람이 장소를 넣은 사람이면 두 목록에 한 번씩 든다. 나를 부르면 받지 않는다", () => {
    const minji = device(MINJI);
    const jinsu = device(JINSU);
    minji.pin("pin-1");
    sync(minji, jinsu);

    jinsu.say(
      "pin-1",
      "c-1",
      `${mentionToken(MINJI)} ${mentionToken(JINSU)} ${mentionToken(MINJI)} 어때?`,
    );

    expect(jinsu.targets("pin-1", "c-1")).toEqual({
      mentions: [MINJI],
      followers: [MINJI],
    });
  });

  it("내가 넣은 장소에 처음 쓴 댓글은 받을 사람이 없다", () => {
    const jinsu = device(JINSU);
    jinsu.pin("pin-1");
    jinsu.say("pin-1", "c-1", "여기 꼭 가자");

    expect(jinsu.targets("pin-1", "c-1")).toEqual({
      mentions: [],
      followers: [],
    });
  });

  it("동시에 쓴 두 댓글은 합친 뒤에 서로를 받는 사람으로 본다. 두 문서가 같은 답을 준다", () => {
    const minji = device(MINJI);
    const junho = device(JUNHO);
    const jinsu = device(JINSU);
    minji.pin("pin-1");
    sync(minji, junho, jinsu);

    // 끊긴 채 둘이 따로 쓴다. 쓴 순간에는 상대의 댓글을 모른다.
    junho.say("pin-1", "c-j", "나는 좋아", 2000);
    jinsu.say("pin-1", "c-s", "나도", 2000);
    expect(jinsu.targets("pin-1", "c-s")).toEqual({
      mentions: [],
      followers: [MINJI],
    });

    sync(minji, junho, jinsu);

    const expected = { mentions: [], followers: [MINJI, JUNHO] };
    expect(jinsu.targets("pin-1", "c-s")).toEqual(expected);
    expect(commentPushTargets(minji.doc, "pin-1", "c-s", JINSU)).toEqual(
      expected,
    );
    expect(commentPushTargets(junho.doc, "pin-1", "c-s", JINSU)).toEqual(
      expected,
    );
  });

  it("남이 그사이 핀을 지웠으면 null이다. 보낼 곳이 없다", () => {
    const minji = device(MINJI);
    const jinsu = device(JINSU);
    minji.pin("pin-1");
    sync(minji, jinsu);
    jinsu.say("pin-1", "c-1", "여기 어때?");

    deletePin(minji.doc, "pin-1", { participantId: MINJI, origin: ORIGIN });
    sync(minji, jinsu);

    expect(jinsu.targets("pin-1", "c-1")).toBeNull();
  });

  it("없는 댓글이면 null이다", () => {
    const jinsu = device(JINSU);
    jinsu.pin("pin-1");

    expect(jinsu.targets("pin-1", "nothing")).toBeNull();
  });

  it("만든 사람을 모르는 핀은 댓글을 쓴 사람만 받는다", () => {
    const jinsu = device(JINSU);
    const doc = jinsu.doc;
    doc.getMap("pins").set("pin-1", new Y.Map([["category", "food"]]));
    addComment(doc, "pin-1", "먼저 왔어요", {
      participantId: MINJI,
      now: () => 1,
      newId: () => "c-0",
    });
    jinsu.say("pin-1", "c-1", "좋다", 2000);

    expect(jinsu.targets("pin-1", "c-1")).toEqual({
      mentions: [],
      followers: [MINJI],
    });
  });
});

describe("commentPushRequest", () => {
  it("문서에 쓴 글과 사람이 쓴 장소 이름을 받는 사람과 함께 담는다", () => {
    const minji = device(MINJI);
    const jinsu = device(JINSU);
    createKakaoPin(
      minji.doc,
      { placeId: "1", query: "부산 광안리 해변" },
      { participantId: MINJI, origin: ORIGIN, newId: () => "pin-1" },
    );
    sync(minji, jinsu);
    jinsu.say("pin-1", "c-1", `  ${mentionToken(SEOYEON)} 밤에 가자  `);

    expect(commentPushRequest(jinsu.doc, "pin-1", "c-1", JINSU)).toEqual({
      pinId: "pin-1",
      commentId: "c-1",
      place: "부산 광안리 해변",
      text: `${mentionToken(SEOYEON)} 밤에 가자`,
      mentions: [SEOYEON],
      followers: [MINJI],
    });
  });

  it("받을 사람이 없으면 null이다. 부탁하지 않는다", () => {
    const jinsu = device(JINSU);
    jinsu.pin("pin-1");
    jinsu.say("pin-1", "c-1", "혼자 보는 메모");

    expect(commentPushRequest(jinsu.doc, "pin-1", "c-1", JINSU)).toBeNull();
  });
});

describe("pushPlaceName", () => {
  function pinOf(doc: Y.Doc, id: string): Pin {
    const pin = readPin(doc, id);
    if (pin === null) {
      throw new Error("핀이 없다");
    }
    return pin;
  }

  it("카카오 핀은 사람이 쓴 이름, 없으면 검색어다", () => {
    const doc = new Y.Doc();
    const ctx = { participantId: MINJI, origin: ORIGIN };
    const a = createKakaoPin(
      doc,
      { placeId: "1", query: "부산 광안리 해변" },
      ctx,
    );
    const b = createKakaoPin(
      doc,
      { placeId: "2", query: "국제시장", name: "시장 구경" },
      ctx,
    );

    expect(pushPlaceName(pinOf(doc, a))).toBe("부산 광안리 해변");
    expect(pushPlaceName(pinOf(doc, b))).toBe("시장 구경");
  });

  it("이름 없는 직접 핀은 빈 글이다. 자리는 자리 제목이다", () => {
    const doc = new Y.Doc();
    const ctx = { participantId: MINJI, origin: ORIGIN };
    const dropped = createDroppedPin(doc, { position: SEOUL }, ctx);
    const slot = createSlot(doc, { title: "점심 먹을 곳", day: 1 }, ctx);

    expect(pushPlaceName(pinOf(doc, dropped))).toBe("");
    expect(pushPlaceName(pinOf(doc, slot))).toBe("점심 먹을 곳");
  });
});
