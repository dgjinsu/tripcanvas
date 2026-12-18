import { describe, expect, it } from "vitest";
import { saveToken } from "../auth/tokenStorage";
import { makeToken, MemoryStorage } from "../test/helpers";
import {
  forgetSavedTrip,
  listOpenableSavedTrips,
  listSavedTrips,
  readSavedTrip,
  saveTrip,
  savedTripKey,
} from "./savedTrips";

const trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};
const participants = [
  { id: "p-1", nickname: "진수", color: "#2563EB", owner: true },
  {
    id: "p-2",
    nickname: "민지",
    color: "#DB2777",
    owner: false,
    removed: true,
  },
];

describe("이 기기의 여행 저장본 (결정 0077)", () => {
  it("여행과 참여자를 두고 다시 읽는다", () => {
    const storage = new MemoryStorage();
    saveTrip(storage, { trip, participants }, 1000);
    expect(readSavedTrip(storage, "t-1")).toEqual({
      trip,
      participants,
      savedAt: 1000,
    });
    expect(readSavedTrip(storage, "t-2")).toBeNull();
  });

  it("모양이 틀리거나 다른 여행을 가리키면 없는 것으로 본다", () => {
    const storage = new MemoryStorage();
    storage.setItem(savedTripKey("t-1"), "{");
    expect(readSavedTrip(storage, "t-1")).toBeNull();
    saveTrip(storage, { trip: { ...trip, id: "t-2" }, participants }, 1);
    storage.setItem(
      savedTripKey("t-1"),
      storage.getItem(savedTripKey("t-2")) ?? "",
    );
    expect(readSavedTrip(storage, "t-1")).toBeNull();
    storage.setItem(
      savedTripKey("t-1"),
      JSON.stringify({
        v: 1,
        trip,
        participants: [{ id: "p-1" }],
        savedAt: 1,
      }),
    );
    expect(readSavedTrip(storage, "t-1")).toBeNull();
    storage.setItem(
      savedTripKey("t-1"),
      JSON.stringify({ v: 2, trip, participants, savedAt: 1 }),
    );
    expect(readSavedTrip(storage, "t-1")).toBeNull();
  });

  it("저장소가 가득 차도 던지지 않는다", () => {
    const storage = new MemoryStorage();
    storage.setItem = () => {
      throw new DOMException("full", "QuotaExceededError");
    };
    expect(() => saveTrip(storage, { trip, participants }, 1)).not.toThrow();
  });

  it("목록은 저장본만 모으고, 열 수 있는 목록은 토큰이 있는 여행만 남긴다", () => {
    const storage = new MemoryStorage();
    saveTrip(storage, { trip, participants }, 1);
    saveTrip(storage, { trip: { ...trip, id: "t-2" }, participants }, 2);
    storage.setItem("tripcanvas.token.t-1", "x");
    expect(listSavedTrips(storage).map((s) => s.trip.id)).toEqual([
      "t-1",
      "t-2",
    ]);
    // 읽지 못하는 토큰은 없는 것과 같다.
    expect(listOpenableSavedTrips(storage)).toEqual([]);
    // 만료된 토큰도 끊긴 동안은 쓴다.
    saveToken(storage, "t-2", makeToken({ trip: "t-2", exp: 1 }));
    expect(listOpenableSavedTrips(storage).map((s) => s.trip.id)).toEqual([
      "t-2",
    ]);
    forgetSavedTrip(storage, "t-2");
    expect(listOpenableSavedTrips(storage)).toEqual([]);
  });
});
