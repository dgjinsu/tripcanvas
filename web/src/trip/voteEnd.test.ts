import { describe, expect, it } from "vitest";
import {
  defaultVoteEndFields,
  formatVoteEnd,
  msUntilRemainingChanges,
  parseVoteEndFields,
  remainingText,
  voteEndFields,
  zonedWallToMs,
} from "./voteEnd";

// 시간대는 이름으로 넘긴다. 이 기기의 시간대에 기대지 않는다(결정 0095).
const at = (iso: string) => Date.parse(iso);
const SEOUL = "Asia/Seoul";
const PARIS = "Europe/Paris";
const MINUTE = 60_000;
const HOUR = 3_600_000;

describe("여행지 벽시계를 그때로 바꾸기", () => {
  it("서울의 21:00은 UTC 12:00이다", () => {
    expect(zonedWallToMs("2027-03-12", 21 * 60, SEOUL)).toBe(
      at("2027-03-12T12:00:00Z"),
    );
    expect(
      parseVoteEndFields({ date: "2027-03-12", time: "21:00" }, SEOUL),
    ).toBe(at("2027-03-12T12:00:00Z"));
  });

  it("파리는 겨울과 여름의 차이가 다르다", () => {
    expect(zonedWallToMs("2027-01-10", 21 * 60, PARIS)).toBe(
      at("2027-01-10T20:00:00Z"),
    );
    expect(zonedWallToMs("2027-07-10", 21 * 60, PARIS)).toBe(
      at("2027-07-10T19:00:00Z"),
    );
  });

  it("여름 시간이 시작해 없는 시각은 건너뛴 만큼 뒤다", () => {
    // 2027-03-28 02:00 CET에 시계를 03:00 CEST로 당긴다.
    const ms = zonedWallToMs("2027-03-28", 2 * 60 + 30, PARIS);
    expect(ms).toBe(at("2027-03-28T01:30:00Z"));
    expect(voteEndFields(ms as number, PARIS)).toEqual({
      date: "2027-03-28",
      time: "03:30",
    });
  });

  it("여름 시간이 끝나 두 번 오는 시각은 앞의 것이다", () => {
    // 2027-10-31 03:00 CEST에 시계를 02:00 CET로 돌린다. 02:30은 두 번 온다.
    expect(zonedWallToMs("2027-10-31", 2 * 60 + 30, PARIS)).toBe(
      at("2027-10-31T00:30:00Z"),
    );
  });

  it("틀린 날짜와 시각은 null이다", () => {
    expect(zonedWallToMs("2027-02-30", 60, SEOUL)).toBeNull();
    for (const time of ["", "9:00", "24:00", "21:60", "21시"]) {
      expect(
        parseVoteEndFields({ date: "2027-03-12", time }, SEOUL),
      ).toBeNull();
    }
    expect(parseVoteEndFields({ date: "", time: "21:00" }, SEOUL)).toBeNull();
  });

  it("그때를 칸 값으로 돌려놓으면 같다", () => {
    const ms = at("2027-03-12T12:05:00Z");
    expect(voteEndFields(ms, SEOUL)).toEqual({
      date: "2027-03-12",
      time: "21:05",
    });
    expect(parseVoteEndFields(voteEndFields(ms, PARIS), PARIS)).toBe(ms);
  });

  it("처음 값은 여행지의 내일 21:00이다", () => {
    // 서울은 이미 3월 13일 새벽이고, 파리는 아직 3월 12일 저녁이다.
    const now = at("2027-03-12T16:00:00Z");
    expect(defaultVoteEndFields(now, SEOUL)).toEqual({
      date: "2027-03-14",
      time: "21:00",
    });
    expect(defaultVoteEndFields(now, PARIS)).toEqual({
      date: "2027-03-13",
      time: "21:00",
    });
  });
});

describe("마감 시각 글", () => {
  const now = at("2027-03-10T00:00:00Z");

  it("여행지의 날짜와 24시간 시각으로 쓴다", () => {
    expect(formatVoteEnd(at("2027-03-12T12:00:00Z"), SEOUL, now, 540)).toBe(
      "3월 12일(금) 21:00",
    );
  });

  it("이 기기와 시계가 다르면 현지 시각이라고 붙인다", () => {
    expect(formatVoteEnd(at("2027-03-12T20:00:00Z"), PARIS, now, 540)).toBe(
      "3월 12일(금) 21:00 (현지 시각)",
    );
    expect(formatVoteEnd(at("2027-03-12T20:00:00Z"), PARIS, now, 60)).toBe(
      "3월 12일(금) 21:00",
    );
  });

  it("지금과 해가 다르면 해를 붙인다", () => {
    expect(formatVoteEnd(at("2028-01-05T03:00:00Z"), SEOUL, now, 540)).toBe(
      "2028년 1월 5일(수) 12:00",
    );
  });
});

describe("남은 시간", () => {
  it("분, 시간, 날로 내려 센다", () => {
    expect(remainingText(0)).toBe("마감됐어요");
    expect(remainingText(-5)).toBe("마감됐어요");
    expect(remainingText(59_999)).toBe("곧 마감돼요");
    expect(remainingText(MINUTE)).toBe("1분 남았어요");
    expect(remainingText(59 * MINUTE + 59_999)).toBe("59분 남았어요");
    expect(remainingText(HOUR)).toBe("1시간 남았어요");
    expect(remainingText(3 * HOUR + 12 * MINUTE + 30_000)).toBe(
      "3시간 12분 남았어요",
    );
    expect(remainingText(24 * HOUR)).toBe("1일 남았어요");
    expect(remainingText(50 * HOUR + 59 * MINUTE)).toBe("2일 2시간 남았어요");
  });

  it("글이 바뀌는 때를 알려 준다", () => {
    expect(msUntilRemainingChanges(0)).toBeNull();
    expect(msUntilRemainingChanges(MINUTE)).toBe(1);
    expect(remainingText(MINUTE - 1)).not.toBe(remainingText(MINUTE));
    expect(msUntilRemainingChanges(90_000)).toBe(30_001);
    expect(remainingText(90_000 - 30_001)).toBe("곧 마감돼요");
    expect(remainingText(90_000 - 30_000)).toBe("1분 남았어요");
    expect(msUntilRemainingChanges(10)).toBe(11);
  });
});
