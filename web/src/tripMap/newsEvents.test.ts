import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addComment, readComments } from "../collab/comments";
import { readDeletedPins } from "../collab/deletedPins";
import { mentionToken } from "../collab/mentions";
import { confirmLodging, readLodging } from "../collab/lodging";
import { addPackingItem, readPacking, setPacked } from "../collab/packing";
import { readPackingChecks } from "../collab/packingChecks";
import {
  confirmPayment,
  deletePayment,
  readPayments,
  recordPayment,
} from "../collab/payments";
import { createKakaoPin, deletePin } from "../collab/pins";
import { addPlaceToDay, confirmPin, unconfirmPin } from "../collab/route";
import { chooseForSlot, createSlot, readTripPins } from "../collab/slots";
import { tripMaps } from "../collab/tripDoc";
import { createTripUndo } from "../collab/undo";
import { readVotes, unvote, vote } from "../collab/votes";
import {
  groupNews,
  liveNews,
  newsKey,
  partitionMentions,
  readNews,
  shownTime,
  type NewsEvent,
} from "./newsEvents";
import { isSeen } from "./newsSeen";

const MIN = 60_000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 17, 3);
const O = "test";
const DAYS = 3;
const DAY_MS = 86_400_000;

/** 한 사람의 기기. 시각은 모두 손으로 준다 */
function device(me: string) {
  const doc = new Y.Doc();
  const ctx = (at: number, id?: string) => ({
    participantId: me,
    origin: O,
    now: () => at,
    ...(id ? { newId: () => id } : {}),
  });
  return {
    doc,
    add: (id: string, at: number, category?: "lodging") =>
      createKakaoPin(
        doc,
        {
          placeId: `k-${id}`,
          query: `${id} 검색어`,
          ...(category ? { category } : {}),
        },
        ctx(at, id),
      ),
    addToDay: (id: string, at: number) =>
      addPlaceToDay(
        doc,
        { kakao: { placeId: `k-${id}`, query: `${id} 검색어` } },
        1,
        ctx(at, id),
      ),
    confirm: (id: string, at: number) => confirmPin(doc, id, 1, ctx(at)),
    unconfirm: (id: string) => unconfirmPin(doc, id, O),
    vote: (id: string, at: number) => vote(doc, id, me, O, () => at),
    unvote: (id: string) => unvote(doc, id, me, O),
    say: (id: string, commentId: string, at: number, call?: string) =>
      addComment(
        doc,
        id,
        `${call ? `${mentionToken(call)} ` : ""}${commentId} 글`,
        ctx(at, commentId),
      ),
    stay: (id: string, nights: number[], at: number) =>
      confirmLodging(doc, id, nights, ctx(at)),
    slot: (id: string, at: number) =>
      createSlot(doc, { title: "저녁 밥집", day: 1 }, ctx(at, id)),
    choose: (slot: string, id: string, at: number) =>
      chooseForSlot(doc, slot, id, ctx(at)),
    item: (id: string, each: boolean) =>
      addPackingItem(doc, { text: id, each }, { origin: O, newId: () => id }),
    pack: (id: string, at: number) => setPacked(doc, id, true, ctx(at)),
    news: (meId = me) => newsOf(doc, meId),
  };
}

function newsOf(doc: Y.Doc, meId: string): NewsEvent[] {
  return readNews({
    pins: readTripPins(doc),
    votes: readVotes(doc),
    comments: readComments(doc),
    lodging: readLodging(doc, DAYS),
    packing: readPackingChecks(doc, readPacking(doc)),
    deleted: readDeletedPins(doc, T0 + DAY_MS).map((pin) => ({
      pin,
      label: pin.name ?? pin.query ?? "",
    })),
    meId,
  });
}

function sync(...devices: { doc: Y.Doc }[]): void {
  for (const from of devices) {
    for (const to of devices) {
      if (from !== to) {
        Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc));
      }
    }
  }
}

const brief = (events: readonly NewsEvent[]) =>
  events.map((e) => `${e.by} ${e.kind} ${e.pinId ?? e.text}`);
const ids = (events: readonly NewsEvent[]) => new Set(events.map((e) => e.key));

describe("남이 한 일 읽기", () => {
  it("문서에 사람과 시각이 있는 일을 최근 것부터 읽고, 문서를 고치지 않는다", () => {
    const junho = device("준호");
    junho.add("market", T0);
    junho.add("hotel", T0 + 1 * MIN, "lodging");
    junho.vote("market", T0 + 2 * MIN);
    junho.say("market", "c1", T0 + 3 * MIN);
    junho.confirm("market", T0 + 4 * MIN);
    junho.stay("hotel", [1, 2], T0 + 5 * MIN);
    junho.slot("dinner", T0 + 6 * MIN);
    junho.add("grill", T0 + 7 * MIN);
    junho.choose("dinner", "grill", T0 + 8 * MIN);
    junho.item("우산", false);
    junho.item("세면도구", true);
    junho.pack("우산", T0 + 9 * MIN);
    junho.pack("세면도구", T0 + 10 * MIN);

    const before = Y.encodeStateAsUpdate(junho.doc);
    const news = junho.news("나");
    expect(brief(news)).toEqual([
      "준호 packing 세면도구",
      "준호 packing 우산",
      "준호 choice dinner",
      "준호 pin grill",
      "준호 slot dinner",
      "준호 lodging hotel",
      "준호 confirm market",
      "준호 comment market",
      "준호 vote market",
      "준호 pin hotel",
      "준호 pin market",
    ]);
    expect(news.find((e) => e.kind === "lodging")?.nights).toEqual([1, 2]);
    expect(Y.encodeStateAsUpdate(junho.doc)).toEqual(before);
    // 내가 한 일은 어느 기기에서 읽어도 나오지 않는다.
    expect(junho.news()).toEqual([]);
  });

  it("누가 했는지 모르면 빼고, 시각만 틀리면 언제인지 모르는 것으로 둔다", () => {
    const junho = device("준호");
    junho.add("a", T0);
    junho.vote("a", T0);
    const { pins, votes, comments } = tripMaps(junho.doc);
    (pins.get("a") as Y.Map<unknown>).delete("createdBy");
    votes.set("a:준호", "어제");
    comments.set("a:c1", { text: "주인 없는 글", at: T0 });
    comments.set("a:c2", { text: "1970년 시계", by: "준호", at: 5 });
    comments.set("a:c3", { text: "먼 앞날", by: "준호", at: 8e15 });
    const [first, ...rest] = junho.news("나");
    expect([first?.text, first?.at]).toEqual(["먼 앞날", 8e15]);
    expect(rest.map((e) => [e.kind, e.at]).sort()).toEqual([
      ["comment", null],
      ["vote", null],
    ]);
  });

  it("지운 장소의 소식은 지웠다는 소식 하나로 바뀌고, 되돌리면 같은 표시로 돌아온다", () => {
    const junho = device("준호");
    junho.add("a", T0);
    junho.vote("a", T0 + 1);
    junho.say("a", "c1", T0 + 2);
    const before = ids(junho.news("나"));
    const undo = createTripUndo(junho.doc);
    deletePin(junho.doc, "a", {
      participantId: "준호",
      origin: undo.origin,
      now: () => T0 + 3,
    });
    expect(junho.news("나").map((e) => [e.kind, e.by, e.at, e.pinId])).toEqual([
      ["delete", "준호", T0 + 3, "a"],
    ]);
    expect(junho.news("준호")).toEqual([]);
    undo.undo();
    expect(ids(junho.news("나"))).toEqual(before);
    undo.destroy();
  });

  it("Day에 바로 넣은 장소는 한 줄이다. 확정을 되돌리고 다시 하면 새 소식이다", () => {
    const junho = device("준호");
    junho.addToDay("a", T0);
    expect(brief(junho.news("나"))).toEqual(["준호 route a"]);
    const first = ids(junho.news("나"));
    junho.unconfirm("a");
    expect(ids(junho.news("나"))).toEqual(first);
    junho.confirm("a", T0 + HOUR);
    expect(
      junho
        .news("나")
        .filter((e) => !first.has(e.key))
        .map((e) => e.kind),
    ).toEqual(["confirm"]);
  });

  it("표를 취소하고 다시 투표해도 새 소식이 아니다", () => {
    const junho = device("준호");
    junho.add("a", T0);
    junho.vote("a", T0);
    const before = ids(junho.news("나"));
    junho.unvote("a");
    junho.vote("a", T0 + 5 * HOUR);
    expect(ids(junho.news("나"))).toEqual(before);
  });
});

describe("동시 편집과 시계", () => {
  it("끊긴 채 한 일이 앞선 시각으로 늦게 와도 본 것으로 치지 않는다", () => {
    const me = device("나");
    const junho = device("준호");
    const minji = device("민지");
    junho.add("a", T0);
    sync(me, junho, minji);

    // 민지는 끊긴 채 세 시간 전에 투표했다. 나는 그 뒤의 일까지 모두 봤다.
    minji.vote("a", T0 + HOUR);
    minji.say("a", "late", T0 + HOUR);
    junho.say("a", "c1", T0 + 4 * HOUR);
    sync(me, junho);
    const seen = { keys: ids(me.news()), until: 0 };
    expect(me.news().every((e) => isSeen(e, seen))).toBe(true);

    sync(me, junho, minji);
    expect(brief(me.news().filter((e) => !isSeen(e, seen))).sort()).toEqual([
      "민지 comment a",
      "민지 vote a",
    ]);
  });

  it("같은 밤에 동시에 다른 숙소를 정하면 남은 결과만 모두에게 같은 소식이다", () => {
    const junho = device("준호");
    const minji = device("민지");
    junho.add("h1", T0, "lodging");
    junho.add("h2", T0, "lodging");
    sync(junho, minji);
    junho.stay("h1", [1, 2], T0 + MIN);
    minji.stay("h2", [2], T0 + MIN);
    sync(junho, minji);
    const stays = (doc: Y.Doc) =>
      newsOf(doc, "나").filter((e) => e.kind === "lodging");
    expect(stays(junho.doc)).toEqual(stays(minji.doc));
    expect(stays(junho.doc).flatMap((e) => e.nights)).toHaveLength(2);
  });

  it("조금 앞선 시각은 지금으로, 하루 넘게 앞선 시각은 모르는 것으로 보여 준다", () => {
    expect(shownTime(T0 - 1, T0)).toBe(T0 - 1);
    expect(shownTime(T0 + 3 * HOUR, T0)).toBe(T0);
    expect(shownTime(T0 + 25 * HOUR, T0)).toBeNull();
    expect(shownTime(null, T0)).toBeNull();
  });

  it("보는 동안 들어온 것만 고르고, 늦게 합쳐진 옛일은 남긴다", () => {
    const junho = device("준호");
    junho.add("old", T0 - HOUR);
    const before = ids(junho.news("나"));
    junho.add("late", T0 - 3 * HOUR);
    junho.add("now", T0 - 10_000);
    junho.add("short", T0 - 8 * MIN);
    junho.add("ahead", T0 + HOUR);
    expect(liveNews(junho.news("나"), before, T0).map((e) => e.pinId)).toEqual([
      "now",
    ]);
  });
});

describe("묶기", () => {
  it("한 사람이 한 시간 안에 이어서 한 일을 묶는다. 사이에 남의 일이 끼어도 묶는다", () => {
    const junho = device("준호");
    const minji = device("민지");
    junho.add("a", T0);
    junho.add("b", T0 + 50 * MIN);
    junho.add("c", T0 + 100 * MIN);
    junho.add("d", T0 + 200 * MIN);
    sync(junho, minji);
    minji.vote("a", T0 + 60 * MIN);
    minji.vote("b", T0 + 61 * MIN);
    minji.say("a", "c1", T0 + 62 * MIN);
    minji.say("a", "c2", T0 + 63 * MIN);
    minji.say("b", "c3", T0 + 64 * MIN);
    minji.confirm("a", T0 + 65 * MIN);
    minji.confirm("b", T0 + 66 * MIN);
    sync(junho, minji);
    expect(
      groupNews(newsOf(junho.doc, "나")).map(
        ({ events }) =>
          `${events[0].kind} ${events.map((e) => e.pinId).join()}`,
      ),
    ).toEqual([
      "pin d",
      "pin c,b,a",
      "confirm b",
      "confirm a",
      "comment b",
      "comment a,a",
      "vote b,a",
    ]);
  });

  it("묶음에 새 소식이 붙어도 묶음의 id가 바뀌지 않는다", () => {
    const junho = device("준호");
    junho.add("a", T0);
    const [before] = groupNews(junho.news("나"));
    junho.add("b", T0 + MIN);
    const [after, ...rest] = groupNews(junho.news("나"));
    expect([after?.id, after?.events.length, rest]).toEqual([
      before?.id,
      2,
      [],
    ]);
  });
});

describe("큰 여행", () => {
  it("핀 300개, 댓글 1,000개에서도 빠르게 계산하고 표시가 겹치지 않는다", () => {
    const people = ["p1", "p2", "p3", "p4", "p5"];
    const uuid = (n: number) =>
      `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
    const pins = Array.from({ length: 300 }, (_, i) => ({
      id: uuid(i),
      category: "food" as const,
      createdBy: people[i % 5]!,
      createdAt: T0 + i * HOUR,
      confirmed: { by: people[(i + 1) % 5]!, at: T0 + i * HOUR + MIN },
      kind: "kakao" as const,
      kakao: { placeId: `${i}`, query: "q" },
    }));
    const input = {
      pins,
      votes: new Map(
        pins.map((pin, i) => [
          pin.id,
          people.map((participantId) => ({ participantId, at: T0 + i })),
        ]),
      ),
      comments: new Map(
        pins.slice(0, 250).map((pin, i) => [
          pin.id,
          Array.from({ length: 4 }, (_, n) => ({
            id: uuid(10_000 + i * 4 + n),
            pinId: pin.id,
            by: people[n]!,
            at: T0 + i + n,
            text: "주차가 안 돼요",
            mentions: [],
          })),
        ]),
      ),
      lodging: { nightCount: 2, nights: new Map() },
      packing: [],
      deleted: [],
      meId: "me",
    };
    readNews(input);
    const started = performance.now();
    const news = readNews(input);
    groupNews(news);
    const took = performance.now() - started;
    expect(news).toHaveLength(300 * 2 + 1500 + 1000);
    expect(ids(news).size).toBe(news.length);
    // 넉넉한 값이다. 실제로는 몇 ms다(결정 0067).
    expect(took).toBeLessThan(200);
  });

  it("표시는 짧고 장소 이름이 들어 있지 않다", () => {
    expect(newsKey("pin:1")).toBe(newsKey("pin:1"));
    expect(newsKey("pin:1")).not.toBe(newsKey("pin:2"));
    expect(newsKey("x".repeat(500)).length).toBeLessThanOrEqual(11);
  });
});

describe("나를 부른 댓글(결정 0075)", () => {
  it("나를 부른 댓글은 부름으로, 남을 부른 댓글은 댓글로 읽는다", () => {
    const junho = device("junho");
    junho.add("market", T0);
    junho.say("market", "c1", T0 + MIN, "me");
    junho.say("market", "c2", T0 + 2 * MIN, "minji");
    const mine = junho.news("me").filter((e) => e.pinId === "market");
    expect(brief(mine)).toEqual([
      "junho comment market",
      "junho mention market",
      "junho pin market",
    ]);
    expect(mine.find((e) => e.kind === "mention")?.commentId).toBe("c1");
    // 민지에게는 c1이 그냥 댓글이고 c2가 부름이다.
    expect(
      junho
        .news("minji")
        .filter((e) => e.kind !== "pin")
        .map((e) => `${e.kind} ${e.commentId}`),
    ).toEqual(["mention c2", "comment c1"]);
  });

  it("동시에 쓴 두 문서에서 같은 부름이 나온다", () => {
    const junho = device("junho");
    const seoyeon = device("seoyeon");
    junho.add("market", T0);
    sync(junho, seoyeon);
    junho.say("market", "c1", T0 + MIN, "me");
    seoyeon.say("market", "c2", T0 + MIN, "me");
    sync(junho, seoyeon);
    const mentions = (d: { news: (me?: string) => NewsEvent[] }) =>
      d.news("me").filter((e) => e.kind === "mention");
    expect(brief(mentions(junho)).sort()).toEqual([
      "junho mention market",
      "seoyeon mention market",
    ]);
    expect(mentions(seoyeon)).toEqual(mentions(junho));
  });

  it("같은 장소에서 한 사람이 이어서 부르면 한 줄이고, 부른 줄을 맨 위로 모은다", () => {
    const junho = device("junho");
    junho.add("market", T0);
    junho.say("market", "c1", T0 + MIN, "me");
    junho.say("market", "c2", T0 + 2 * MIN, "me");
    junho.add("tower", T0 + 3 * MIN);
    const { mentions, rest } = partitionMentions(groupNews(junho.news("me")));
    expect(mentions.map((g) => g.events.map((e) => e.commentId))).toEqual([
      ["c2", "c1"],
    ]);
    expect(rest.map((g) => g.events[0].kind)).toEqual(["pin"]);
  });

  it("부름의 표시는 같은 댓글의 댓글 표시와 같다. 옛 화면에서 본 댓글이면 본 것이다", () => {
    const junho = device("junho");
    junho.add("market", T0);
    junho.say("market", "c1", T0 + MIN, "me");
    const mention = junho.news("me").find((e) => e.kind === "mention");
    const comment = junho.news("minji").find((e) => e.kind === "comment");
    expect(mention?.key).toBe(newsKey("comment:c1"));
    expect(mention?.key).toBe(comment?.key);
  });

  it("보는 동안 들어온 부름은 새 소식으로 남긴다", () => {
    const junho = device("junho");
    junho.add("market", T0 - HOUR);
    const before = ids(junho.news("me"));
    junho.say("market", "c1", T0 - 10_000, "me");
    junho.say("market", "c2", T0 - 5_000);
    expect(
      liveNews(junho.news("me"), before, T0).map((e) => e.commentId),
    ).toEqual(["c2"]);
  });
});

describe("보낸 돈 (결정 0100)", () => {
  const pay = (doc: Y.Doc, by: string, from: string, to: string, at: number) =>
    recordPayment(
      doc,
      { from, to, won: 12_000 },
      { origin: O, participantId: by, now: () => at },
    );
  const paymentNews = (doc: Y.Doc, meId: string) =>
    readNews({
      pins: [],
      votes: new Map(),
      comments: new Map(),
      lodging: readLodging(doc, DAYS),
      packing: [],
      payments: readPayments(doc),
      deleted: [],
      meId,
    }).map((e) => `${e.by} ${e.kind} ${e.payment?.from}→${e.payment?.to}`);

  it("남이 적은 보낸 돈과 받았다는 확인이 소식이다. 내가 한 것은 뺀다", () => {
    const doc = new Y.Doc();
    const id = pay(doc, "u2", "u2", "u1", T0)!;
    expect(paymentNews(doc, "u1")).toEqual(["u2 payment u2→u1"]);
    expect(paymentNews(doc, "u2")).toEqual([]);
    confirmPayment(doc, id, {
      origin: O,
      participantId: "u1",
      now: () => T0 + HOUR,
    });
    expect(paymentNews(doc, "u2")).toEqual(["u1 received u2→u1"]);
    expect(paymentNews(doc, "u3")).toEqual([
      "u1 received u2→u1",
      "u2 payment u2→u1",
    ]);
  });

  it("받은 사람이 직접 적은 기록은 적은 소식 하나다", () => {
    const doc = new Y.Doc();
    pay(doc, "u1", "u2", "u1", T0);
    expect(paymentNews(doc, "u3")).toEqual(["u1 payment u2→u1"]);
  });

  it("지우고 같은 차례로 다시 적으면 새 소식이다", () => {
    const doc = new Y.Doc();
    const first = pay(doc, "u2", "u2", "u1", T0)!;
    const before = ids(
      readNews({
        pins: [],
        votes: new Map(),
        comments: new Map(),
        lodging: readLodging(doc, DAYS),
        packing: [],
        payments: readPayments(doc),
        deleted: [],
        meId: "u1",
      }),
    );
    deletePayment(doc, first, O);
    expect(pay(doc, "u2", "u2", "u1", T0 + HOUR)).toBe(first);
    const after = readNews({
      pins: [],
      votes: new Map(),
      comments: new Map(),
      lodging: readLodging(doc, DAYS),
      packing: [],
      payments: readPayments(doc),
      deleted: [],
      meId: "u1",
    });
    expect(after).toHaveLength(1);
    expect(before.has(after[0]!.key)).toBe(false);
  });
});
