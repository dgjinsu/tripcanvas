import { describe, expect, it } from "vitest";
import type { DeletedPin } from "../collab/deletedPins";
import {
  agoText,
  deletedFacts,
  deletedLabel,
  restoreMessage,
} from "./deletedViews";

const base: DeletedPin = {
  id: "p1",
  by: "u1",
  at: 0,
  category: "sight",
  slot: false,
  confirmed: false,
  day: null,
  votes: 0,
  comments: 0,
  nights: [],
};

describe("지운 장소의 글", () => {
  it("이름은 사람이 쓴 이름, 검색어 순서다. 자리는 제목으로 부른다", () => {
    expect(deletedLabel({ ...base, name: "광장시장", query: "광장" })).toBe(
      "광장시장",
    );
    expect(deletedLabel({ ...base, query: "부산 해운대" })).toBe("부산 해운대");
    expect(deletedLabel(base)).toBe("이름 없는 장소");
    expect(deletedLabel({ ...base, slot: true, name: "점심" })).toBe(
      "‘점심’ 자리",
    );
  });

  it("함께 돌아오는 것을 적는다", () => {
    expect(deletedFacts(base)).toEqual([]);
    expect(
      deletedFacts({ ...base, confirmed: true, day: 2, votes: 3, comments: 1 }),
    ).toEqual(["Day 2 동선", "표 3", "댓글 1"]);
    expect(deletedFacts({ ...base, confirmed: true })).toEqual(["확정"]);
    expect(
      deletedFacts({ ...base, category: "lodging", nights: [1, 2] }),
    ).toEqual(["1·2박째 숙소"]);
  });

  it("얼마 전인지 적는다. 앞선 시각은 방금이다", () => {
    const now = 10 * 86_400_000;
    expect(agoText(now + 5_000, now)).toBe("방금");
    expect(agoText(now - 5 * 60_000, now)).toBe("5분 전");
    expect(agoText(now - 3 * 3_600_000, now)).toBe("3시간 전");
    expect(agoText(now - 2 * 86_400_000, now)).toBe("2일 전");
  });

  it("되살린 결과와 돌아오지 못한 것을 알린다", () => {
    expect(
      restoreMessage("이기대공원", {
        status: "restored",
        outsideDay: 4,
        takenNights: [2],
        takenSlots: [],
      }),
    ).toEqual({
      text: "이기대공원을 되살렸어요.",
      note: "Day 4는 지금 여행 기간 밖이라 날짜를 정하지 않은 확정 장소로 돌아왔어요. 2박째는 다른 숙소로 정해져 있어 그대로 뒀어요.",
      restored: true,
    });
    expect(restoreMessage("국밥", { status: "live" })).toMatchObject({
      text: "국밥을 이미 다른 사람이 되살렸어요.",
      restored: true,
    });
    expect(restoreMessage("국밥", { status: "gone" }).restored).toBe(false);
  });
});
