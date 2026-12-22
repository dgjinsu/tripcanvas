import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { readComments } from "../collab/comments";
import { readDeletedPins } from "../collab/deletedPins";
import { readLodging } from "../collab/lodging";
import { readPackingChecks } from "../collab/packingChecks";
import { EACH, readPacking } from "../collab/packing";
import { readRoute } from "../collab/route";
import { readTripPins } from "../collab/slots";
import { readVotes } from "../collab/votes";
import { parseDate, tripDays } from "../trip/days";
import { deletedLabel } from "../tripMap/deletedViews";
import { readNews } from "../tripMap/newsEvents";
import { demoTrip, DEMO_PARTICIPANTS, ME, seedDemo } from "./demoTrip";

const NOW = Date.parse("2026-12-17T12:00:00+09:00");

describe("견본 여행의 기간", () => {
  it("언제 열어도 3주 뒤부터 첫 토요일에 떠나는 2박 3일이다", () => {
    for (let day = 0; day < 14; day++) {
      const now = NOW + day * 86_400_000;
      const { startDate, endDate } = demoTrip(now);
      const start = parseDate(startDate) ?? 0;
      expect(new Date(start).getUTCDay()).toBe(6);
      expect((start - now) / 86_400_000).toBeGreaterThan(20);
      expect((start - now) / 86_400_000).toBeLessThan(28);
      expect(tripDays(startDate, endDate)).toHaveLength(3);
    }
  });

  it("한국 날짜로 센다", () => {
    // 한국은 12월 19일(토) 0시 30분, UTC는 아직 18일이다.
    const now = Date.parse("2026-12-19T00:30:00+09:00");
    expect(demoTrip(now).startDate).toBe("2027-01-09");
  });
});

describe("견본 여행의 내용", () => {
  const doc = new Y.Doc();
  const seed = seedDemo(doc, NOW);
  const pins = readTripPins(doc);
  const votes = readVotes(doc);
  const people = new Set(DEMO_PARTICIPANTS.map(({ id }) => id));
  const pinOf = (name: string) => {
    const pin = pins.find((each) => each.name === name);
    if (!pin) {
      throw new Error(`핀이 없다: ${name}`);
    }
    return pin;
  };

  it("지운 장소가 하나 있고 표와 댓글을 함께 되살릴 수 있다", () => {
    expect(readDeletedPins(doc, NOW)).toEqual([
      expect.objectContaining({
        name: "이기대공원",
        by: "demo-junho",
        votes: 1,
        comments: 1,
      }),
    ]);
    expect(pins.some((pin) => pin.name === "이기대공원")).toBe(false);
  });

  it("핀은 모두 직접 핀이고 자리만 빼고 위치와 이름이 있다", () => {
    for (const pin of pins) {
      expect(pin.kind).toBe("dropped");
      expect(pin.kind === "dropped" && pin.position !== null).toBe(!pin.slot);
      expect(pin.slot?.title ?? pin.name).toBeTruthy();
    }
  });

  it("숙소 후보는 가격과 메모가 있고 묵을 밤은 하나도 정하지 않았다", () => {
    const lodgings = pins.filter((pin) => pin.category === "lodging");
    expect(lodgings).toHaveLength(4);
    expect(new Set(seed.lodgings.map(({ pinId }) => pinId))).toEqual(
      new Set(lodgings.map(({ id }) => id)),
    );
    for (const { pricePerNight, memo } of lodgings) {
      expect(pricePerNight).toBeGreaterThan(0);
      expect(memo).toBeTruthy();
    }
    expect(readLodging(doc, 3)).toMatchObject({ nightCount: 2 });
    expect(readLodging(doc, 3).nights.size).toBe(0);
  });

  it("숙소 1등이 동점이고 나는 아직 투표하지 않아서 내 표로 갈린다", () => {
    const voters = seed.lodgings.map(({ pinId }) =>
      (votes.get(pinId) ?? []).map(({ participantId }) => participantId),
    );
    const counts = voters.map(({ length }) => length).sort((a, b) => b - a);
    expect(counts).toEqual([2, 2, 1, 0]);
    expect(voters.flat()).not.toContain(ME);
  });

  it("동선에 Day마다 장소가 있고 점심은 투표로 정할 자리다", () => {
    const route = readRoute(doc, 3);
    const names = [1, 2, 3].map((day) =>
      (route.days.get(day) ?? []).map((id) => {
        const pin = pins.find((each) => each.id === id);
        return pin?.slot?.title ?? pin?.name;
      }),
    );
    expect(names).toEqual([
      ["부산역", "점심 밥집", "감천문화마을", "자갈치시장"],
      ["동백섬", "해운대해수욕장", "광안리해수욕장"],
      ["흰여울문화마을", "국제시장"],
    ]);
    const slot = pins.find((pin) => pin.slot)?.slot;
    expect(slot).toMatchObject({ choice: null });
    expect(slot?.picks).toHaveLength(3);
    expect(pinOf("부산역").arriveAt).toBe(660);
  });

  it("표, 댓글, 준비물에 나오는 사람은 모두 참여자다", () => {
    const comments = [...readComments(doc).values()].flat();
    expect(comments).toHaveLength(5);
    const packing = readPacking(doc);
    expect(packing.map(({ text, group }) => [text, group])).toEqual([
      ["신분증", "서류"],
      ["보조 배터리", "전자기기"],
      ["돗자리", null],
    ]);
    const used = [
      ...pins.map(({ createdBy }) => createdBy),
      ...[...votes.values()].flat().map(({ participantId }) => participantId),
      ...comments.map(({ by }) => by),
      ...packing.flatMap(({ assignee, packedBy }) => [
        ...(assignee === null || assignee === EACH ? [] : [assignee]),
        ...packedBy,
      ]),
    ];
    expect(used.filter((id) => id === null || !people.has(id))).toEqual([]);
  });

  it("민지가 감천문화마을 댓글에서 나를 부른 것만 새 소식이다", () => {
    const news = readNews({
      pins,
      votes,
      comments: readComments(doc),
      lodging: readLodging(doc, 3),
      packing: readPackingChecks(doc, readPacking(doc)),
      // 지운 장소(결정 0078)는 부른 댓글보다 먼저 일어나 본 것이다.
      deleted: readDeletedPins(doc, Date.now()).map((pin) => ({
        pin,
        label: deletedLabel(pin),
      })),
      meId: ME,
    });
    const fresh = news.filter((e) => e.at === null || e.at > seed.seenUntil);
    expect(fresh.map(({ kind, by, pinId }) => ({ kind, by, pinId }))).toEqual([
      { kind: "mention", by: "demo-minji", pinId: pinOf("감천문화마을").id },
    ]);
  });

  it("앞날에 쓴 글이 없다", () => {
    const times = [...readComments(doc).values()].flat().map(({ at }) => at);
    expect(Math.max(...times.map((at) => at ?? Infinity))).toBeLessThan(NOW);
    expect(
      Math.max(...pins.map(({ createdAt }) => createdAt ?? Infinity)),
    ).toBeLessThan(NOW);
  });

  it("나 말고는 지어낸 사람임을 이름에 적는다", () => {
    for (const { id, nickname } of DEMO_PARTICIPANTS) {
      expect(nickname.endsWith("(견본)")).toBe(id !== ME);
    }
  });
});
