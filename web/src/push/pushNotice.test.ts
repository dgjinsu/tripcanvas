import { describe, expect, it } from "vitest";
import {
  buildNotice,
  isApplePush,
  isWhereMessage,
  noticeUrl,
  openPinMessage,
  openPinUrl,
  parsePushPayload,
  pickWindow,
  readNoticeData,
  readOpenPinMessage,
  readWhereAnswer,
  watchingTrip,
  WHERE_MESSAGE,
  type PushPayload,
} from "./pushNotice";

const TRIP = "0195a7c2-1111-7000-8000-000000000001";
const OTHER_TRIP = "0195a7c2-1111-7000-8000-000000000002";
const PIN = "0195a7c2-2222-7000-8000-000000000001";

function payload(overrides: Record<string, unknown> = {}): unknown {
  return {
    v: 1,
    kind: "comment",
    tripId: TRIP,
    pinId: PIN,
    commentId: "c-1",
    trip: "부산 2박 3일",
    sender: "민지",
    place: "광안리 해변",
    title: "민지가 광안리 해변에 댓글을 남겼어요",
    body: "밤에 다시 와도 좋을 것 같아요",
    at: 1_700_000_000_000,
    ...overrides,
  };
}

function parsed(overrides: Record<string, unknown> = {}): PushPayload {
  const value = parsePushPayload(payload(overrides));
  if (value === null) {
    throw new Error("읽지 못했다");
  }
  return value;
}

describe("parsePushPayload", () => {
  it("모양이 맞으면 읽는다", () => {
    expect(parsePushPayload(payload())).toEqual({
      kind: "comment",
      tripId: TRIP,
      pinId: PIN,
      commentId: "c-1",
      trip: "부산 2박 3일",
      sender: "민지",
      place: "광안리 해변",
      title: "민지가 광안리 해변에 댓글을 남겼어요",
      body: "밤에 다시 와도 좋을 것 같아요",
      at: 1_700_000_000_000,
    });
  });

  it.each([
    ["다른 판", { v: 2 }],
    ["모르는 종류", { kind: "vote" }],
    ["여행 id가 UUID가 아님", { tripId: "../admin" }],
    ["핀 id에 빗금", { pinId: "a/b" }],
    ["댓글 id가 비었음", { commentId: "" }],
    ["제목이 비었음", { title: "  " }],
    ["글이 글자가 아님", { body: 3 }],
  ])("%s이면 null이다", (_name, overrides) => {
    expect(parsePushPayload(payload(overrides))).toBeNull();
  });

  it("null과 글은 null이다", () => {
    expect(parsePushPayload(null)).toBeNull();
    expect(parsePushPayload("hello")).toBeNull();
  });

  it("공백을 하나로 줄이고 긴 글은 자른다", () => {
    const value = parsed({ body: `  여기\n\n어때   ${"가".repeat(300)}` });
    expect(value.body.startsWith("여기 어때 가")).toBe(true);
    expect(Array.from(value.body)).toHaveLength(201);
    expect(value.body.endsWith("…")).toBe(true);
  });

  it("시각이 없으면 지금이다", () => {
    expect(parsed({ at: "어제" }).at).toBeGreaterThan(1_700_000_000_000);
  });
});

describe("buildNotice", () => {
  it("처음 알림은 서버의 제목과 따옴표 친 글, 여행 제목이다", () => {
    const notice = buildNotice(parsed(), null);

    expect(notice.title).toBe("민지가 광안리 해변에 댓글을 남겼어요");
    expect(notice.options).toMatchObject({
      body: "“밤에 다시 와도 좋을 것 같아요”\n부산 2박 3일",
      tag: `${TRIP}:${PIN}`,
      renotify: false,
      timestamp: 1_700_000_000_000,
      data: { v: 1, tripId: TRIP, pinId: PIN, count: 1, mentioned: false },
    });
  });

  it("같은 장소에 남은 알림이 있으면 수를 더해 합치고 소리 없이 바꾼다", () => {
    const first = buildNotice(parsed(), null);
    const second = buildNotice(
      parsed({ sender: "준호", body: "주차는 어려워요" }),
      first.options.data,
    );

    expect(second.title).toBe("광안리 해변에 새 댓글이 2개 있어요");
    expect(second.options.body).toBe("준호: 주차는 어려워요\n부산 2박 3일");
    expect(second.options.renotify).toBe(false);
    expect(second.options.data.count).toBe(2);
  });

  it("나를 부른 댓글은 제목을 그대로 두고 다시 울린다. 다음에 합칠 때도 잊지 않는다", () => {
    const first = buildNotice(parsed(), null);
    const mention = buildNotice(
      parsed({
        kind: "mention",
        title: "민지가 광안리 해변 댓글에서 나를 불렀어요",
        body: "@진수 같이 갈래?",
      }),
      first.options.data,
    );

    expect(mention.title).toBe("민지가 광안리 해변 댓글에서 나를 불렀어요");
    expect(mention.options.body).toBe(
      "“@진수 같이 갈래?”\n부산 2박 3일 · 이 장소 새 댓글 2개",
    );
    expect(mention.options.renotify).toBe(true);

    const third = buildNotice(parsed(), mention.options.data);
    expect(third.title).toBe(
      "광안리 해변에 나를 부른 댓글을 포함해 새 댓글이 3개 있어요",
    );
    expect(third.options.renotify).toBe(false);
  });

  it("알림에 붙여 둔 값은 다시 읽힌다. 남의 값은 읽지 않는다", () => {
    const data = buildNotice(parsed(), null).options.data;

    expect(readNoticeData(data)).toEqual(data);
    expect(readNoticeData({ ...data, count: 0 })).toBeNull();
    expect(readNoticeData({ title: "다른 알림" })).toBeNull();
    expect(readNoticeData(undefined)).toBeNull();
  });
});

describe("여는 주소", () => {
  it("여행과 장소 id로 짓는다", () => {
    const data = buildNotice(parsed(), null).options.data;

    expect(noticeUrl(data)).toBe(`/trips/${TRIP}?pin=${PIN}`);
  });

  it("창에 보내는 메시지도 같은 주소로 옮긴다. 모양이 틀린 메시지는 버린다", () => {
    const message = openPinMessage(buildNotice(parsed(), null).options.data);

    expect(readOpenPinMessage(message)).toEqual(message);
    expect(openPinUrl(message)).toBe(`/trips/${TRIP}?pin=${PIN}`);
    expect(readOpenPinMessage({ ...message, tripId: "https://x" })).toBeNull();
    expect(readOpenPinMessage({ ...message, type: "other" })).toBeNull();
  });
});

describe("창 고르기", () => {
  const at = (path: string) => `https://tripcanvas.example${path}`;

  it("그 여행 화면이 보이고 초점이 있으면 보고 있는 것이다", () => {
    const watching = {
      url: at(`/trips/${TRIP}?pin=x`),
      visibilityState: "visible",
      focused: true,
    };

    expect(watchingTrip([watching], TRIP)).toBe(true);
    expect(watchingTrip([{ ...watching, focused: false }], TRIP)).toBe(false);
    expect(
      watchingTrip([{ ...watching, visibilityState: "hidden" }], TRIP),
    ).toBe(false);
    expect(watchingTrip([watching], OTHER_TRIP)).toBe(false);
    expect(
      watchingTrip([{ ...watching, url: at(`/trips/${TRIP}x`) }], TRIP),
    ).toBe(false);
  });

  it("그 여행 화면, 초점 있는 창 순서로 고른다. 없으면 -1이다", () => {
    const home = { url: at("/"), visibilityState: "visible", focused: true };
    const trip = {
      url: at(`/trips/${TRIP}`),
      visibilityState: "hidden",
      focused: false,
    };
    const other = {
      url: at(`/trips/${OTHER_TRIP}`),
      visibilityState: "hidden",
      focused: false,
    };

    expect(pickWindow([home, other, trip], TRIP)).toBe(2);
    expect(pickWindow([other, home], TRIP)).toBe(1);
    expect(pickWindow([], TRIP)).toBe(-1);
  });
});

describe("지금 주소 묻기", () => {
  it("묻는 메시지를 알아본다", () => {
    expect(isWhereMessage({ type: WHERE_MESSAGE })).toBe(true);
    expect(isWhereMessage({ type: "tripcanvas:open-pin" })).toBe(false);
    expect(isWhereMessage(WHERE_MESSAGE)).toBe(false);
    expect(isWhereMessage(null)).toBe(false);
  });

  it("같은 출처의 주소만 답으로 받는다", () => {
    const origin = "https://trip.example";
    expect(readWhereAnswer(`${origin}/trips/${TRIP}`, origin)).toBe(
      `${origin}/trips/${TRIP}`,
    );
    expect(readWhereAnswer("https://evil.example/trips/x", origin)).toBeNull();
    expect(readWhereAnswer("/trips/x", origin)).toBeNull();
    expect(readWhereAnswer(42, origin)).toBeNull();
  });
});

describe("isApplePush", () => {
  it("애플 푸시 주소만 참이다", () => {
    expect(isApplePush("https://web.push.apple.com/QGuQyavXutnMH")).toBe(true);
    expect(isApplePush("https://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isApplePush("https://push.apple.com.evil.example/x")).toBe(false);
    expect(isApplePush(null)).toBe(false);
    expect(isApplePush("not a url")).toBe(false);
  });
});
