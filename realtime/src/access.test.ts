import { describe, expect, it } from "vitest";
import { parseAccessNotice } from "./access.js";

const TRIP = "0193a4b2-7c1d-7e2f-8a3b-4c5d6e7f8a9b";
const PARTICIPANT = "0193a4b2-7c1d-7e2f-8a3b-000000000001";

describe("parseAccessNotice", () => {
  it("여행 id만 있으면 여행을 지운 알림이다", () => {
    expect(parseAccessNotice(TRIP)).toEqual({
      tripId: TRIP,
      participantId: null,
    });
  });

  it("여행 id와 참여자 id가 있으면 내보낸 알림이다", () => {
    expect(parseAccessNotice(`${TRIP}:${PARTICIPANT}`)).toEqual({
      tripId: TRIP,
      participantId: PARTICIPANT,
    });
  });

  it("대문자 UUID는 소문자로 읽는다", () => {
    expect(parseAccessNotice(TRIP.toUpperCase())?.tripId).toBe(TRIP);
  });

  it.each([undefined, "", "trip", `${TRIP}:`, `${TRIP}:x`, `x${TRIP}`])(
    "모양이 틀리면 null이다: %s",
    (payload) => {
      expect(parseAccessNotice(payload)).toBeNull();
    },
  );
});
