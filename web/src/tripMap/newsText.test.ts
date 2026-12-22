import { describe, expect, it } from "vitest";
import { groupNews, type NewsEvent } from "./newsEvents";
import { buildNewsDays, type NewsNames } from "./newsText";

// 2026년 1월 2일(금) 오후 3시. 이 기기의 시간대다.
const NOW = new Date(2026, 0, 2, 15).getTime();
const MIN = 60_000;
const HOUR = 60 * MIN;

const names: NewsNames = {
  pinName: (id) => id,
  slotTitle: () => "저녁 밥집",
  participants: [
    { id: "p-junho", nickname: "준호", color: "#047857" },
    { id: "p-seoyeon", nickname: "서연", color: "#B45309" },
  ],
};

let serial = 0;
const event = (
  kind: NewsEvent["kind"],
  at: number | null,
  more: Partial<NewsEvent> = {},
): NewsEvent => ({
  key: `k${(serial += 1)}`,
  kind,
  by: "p-junho",
  at,
  pinId: "국제시장",
  ...more,
});
const build = (...events: NewsEvent[]) =>
  buildNewsDays(groupNews(events), names, NOW);
const lines = (...events: NewsEvent[]) =>
  build(...events).flatMap((day) =>
    day.rows.map((row) =>
      [row.name + row.rest, row.detail, row.time].filter(Boolean).join(" / "),
    ),
  );

describe("소식 글", () => {
  it("하나짜리", () => {
    const at = NOW - 2 * HOUR;
    expect(lines(event("pin", at, { pinId: "광안리 달빛스테이" }))).toEqual([
      "준호가 광안리 달빛스테이를 후보로 넣었어요 / 2시간 전",
    ]);
    expect(lines(event("route", at, { by: "p-seoyeon" }))).toEqual([
      "서연이 국제시장을 동선에 넣었어요 / 2시간 전",
    ]);
    expect(lines(event("slot", at))).toEqual([
      "준호가 ‘저녁 밥집’ 자리를 넣었어요 / 2시간 전",
    ]);
    expect(lines(event("confirm", at))).toEqual([
      "준호가 국제시장을 확정했어요 / 2시간 전",
    ]);
    expect(lines(event("lodging", at, { nights: [1, 2] }))).toEqual([
      "준호가 국제시장을 1·2박째 숙소로 정했어요 / 2시간 전",
    ]);
    expect(lines(event("choice", at))).toEqual([
      "준호가 ‘저녁 밥집’ 자리에 갈 곳을 정했어요 / 국제시장 / 2시간 전",
    ]);
    expect(lines(event("comment", at, { text: "주차가 안 돼" }))).toEqual([
      "준호가 국제시장에 댓글을 남겼어요 / 주차가 안 돼 / 2시간 전",
    ]);
    expect(lines(event("vote", at))).toEqual([
      "준호가 국제시장에 투표했어요 / 2시간 전",
    ]);
    expect(
      lines(
        event("packing", at, { pinId: null, text: "우산", by: "p-seoyeon" }),
      ),
    ).toEqual(["서연이 준비물 ‘우산’을 챙겼어요 / 2시간 전"]);
  });

  it("묶은 것은 이름을 두 개까지 적고, 장소는 펼쳐서 고른다", () => {
    const pins = ["가", "나", "다"].map((pinId, i) =>
      event("pin", NOW - i * MIN, { pinId }),
    );
    expect(lines(...pins)).toEqual([
      "준호가 장소 3곳을 후보로 넣었어요 / 가, 나 외 1곳 / 방금",
    ]);
    const [row] = build(...pins)[0]!.rows;
    expect(row?.pinId).toBeNull();
    expect(row?.targets.map((t) => t.pinId)).toEqual(["가", "나", "다"]);

    const talks = [1, 2].map((i) =>
      event("comment", NOW - i * MIN, { text: `글 ${i}` }),
    );
    expect(lines(...talks)).toEqual([
      "준호가 국제시장에 댓글 2개를 남겼어요 / 글 1 / 1분 전",
    ]);
    // 한 장소의 댓글을 묶은 줄은 바로 카드를 연다.
    expect(build(...talks)[0]!.rows[0]).toMatchObject({
      pinId: "국제시장",
      targets: [],
    });
    const packed = ["우산", "버너"].map((text) =>
      event("packing", NOW - MIN, { pinId: null, text }),
    );
    expect(lines(...packed)).toEqual([
      "준호가 준비물 2개를 챙겼어요 / 우산, 버너 / 1분 전",
    ]);
    expect(build(...packed)[0]!.rows[0]).toMatchObject({
      pinId: null,
      targets: [],
    });
  });

  it("목록에 없는 사람은 다른 화면처럼 적는다", () => {
    const [day] = build(event("vote", NOW, { by: "p-x" }));
    expect(day!.rows[0]).toMatchObject({
      name: "알 수 없는 사람",
      rest: "이 국제시장에 투표했어요",
      avatar: { nickname: "?" },
    });
  });
});

describe("보낸 돈 소식 글 (결정 0100)", () => {
  const at = NOW - 2 * HOUR;
  const paid = (by: string, from: string, to: string) =>
    event(by === "received" ? "received" : "payment", at, {
      by: by === "received" ? to : by,
      pinId: null,
      payment: { from, to, won: 12_000 },
    });
  const me = { ...names, meId: "p-me" };
  const linesFor = (...events: NewsEvent[]) =>
    buildNewsDays(groupNews(events), me, NOW).flatMap((day) =>
      day.rows.map((row) => row.name + row.rest),
    );

  it("누가 적었는지에 따라 보냈어요, 받았어요, 보낸 돈으로 적었어요다", () => {
    expect(linesFor(paid("p-junho", "p-junho", "p-me"))).toEqual([
      "준호가 나에게 12,000원 보냈어요",
    ]);
    expect(linesFor(paid("p-junho", "p-seoyeon", "p-junho"))).toEqual([
      "준호가 서연에게서 12,000원 받았어요",
    ]);
    expect(linesFor(paid("p-junho", "p-seoyeon", "p-me"))).toEqual([
      "준호가 서연 → 나 12,000원을 보낸 돈으로 적었어요",
    ]);
    expect(linesFor(paid("received", "p-me", "p-junho"))).toEqual([
      "준호가 내가 보낸 12,000원을 받았어요",
    ]);
    expect(linesFor(paid("received", "p-seoyeon", "p-junho"))).toEqual([
      "준호가 서연이 보낸 12,000원을 받았어요",
    ]);
  });

  it("보낸 돈 소식은 묶지 않고 카드도 열지 않는다", () => {
    const rows = build(
      paid("p-junho", "p-junho", "p-me"),
      paid("p-junho", "p-junho", "p-seoyeon"),
    ).flatMap((day) => day.rows);
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.pinId === null)).toBe(true);
  });
});

describe("날짜 묶음과 시계", () => {
  it("날짜별로 최근 것부터, 시각을 모르는 것은 맨 뒤다", () => {
    const days = build(
      event("vote", NOW + 400 * 24 * HOUR),
      event("vote", NOW + 5 * HOUR),
      event("vote", NOW - 20 * MIN, { by: "p-seoyeon" }),
      event("vote", NOW - 20 * HOUR),
      event("vote", new Date(2025, 11, 30, 0, 5).getTime()),
      event("vote", null),
    );
    expect(days.map((d) => [d.label, d.rows.map((r) => r.time)])).toEqual([
      ["오늘", ["방금", "20분 전"]],
      ["어제", ["오후 7:00"]],
      ["2025년 12월 30일(화)", ["오전 12:05"]],
      ["언제인지 알 수 없어요", [null, null]],
    ]);
  });

  it("빈 목록은 날짜가 없다", () => {
    expect(build()).toEqual([]);
  });
});

describe("부른 소식 글(결정 0075)", () => {
  it("나를 부른 댓글은 장소 이름과 함께 적고, 글의 부름은 지금 이름으로 바꾼다", () => {
    const at = NOW - 5 * MIN;
    expect(
      lines(
        event("mention", at, {
          pinId: "감천문화마을",
          text: "<@me> <@p-seoyeon> 여기 가 보자",
        }),
      ),
    ).toEqual([
      "준호가 감천문화마을 댓글에서 나를 불렀어요 / @알 수 없는 사람 @서연 여기 가 보자 / 5분 전",
    ]);
  });

  it("이어서 부르면 횟수를 적는다", () => {
    const at = NOW - 5 * MIN;
    expect(
      lines(
        event("mention", at, { text: "<@me> 하나" }),
        event("mention", at - MIN, { text: "<@me> 둘" }),
      ),
    ).toEqual([
      "준호가 국제시장 댓글에서 나를 2번 불렀어요 / @알 수 없는 사람 하나 / 5분 전",
    ]);
  });

  it("남을 부른 댓글도 이름으로 보인다", () => {
    expect(
      lines(event("comment", NOW - 5 * MIN, { text: "<@p-seoyeon> 봤어?" })),
    ).toEqual(["준호가 국제시장에 댓글을 남겼어요 / @서연 봤어? / 5분 전"]);
  });
});
