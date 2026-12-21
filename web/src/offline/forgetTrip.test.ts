import { describe, expect, it, vi } from "vitest";
import { MemoryStorage } from "../test/helpers";
import { forgetTripOnDevice } from "./forgetTrip";
import { readSavedTrip, saveTrip } from "./savedTrips";

const trip = {
  id: "t-1",
  title: "부산",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
};

function fakeDatabases(names: string[] | null) {
  return {
    deleteDatabase: vi.fn<(name: string) => IDBOpenDBRequest>(
      () => ({}) as IDBOpenDBRequest,
    ),
    databases: vi.fn(() =>
      names === null
        ? Promise.reject(new Error("없음"))
        : Promise.resolve(names.map((name) => ({ name, version: 1 }))),
    ),
  };
}

describe("forgetTripOnDevice (결정 0077)", () => {
  it("여행 정보 저장본과 그 여행의 문서·핀 페이지 저장본을 지운다", async () => {
    const storage = new MemoryStorage();
    saveTrip(storage, { trip, participants: [] }, 1);
    const databases = fakeDatabases([
      "tripcanvas.trip:t-1",
      "tripcanvas.page:t-1:p-1",
      "tripcanvas.page:t-12:p-1",
      "tripcanvas.trip:t-2",
    ]);
    await forgetTripOnDevice("t-1", { storage, databases });
    expect(readSavedTrip(storage, "t-1")).toBeNull();
    expect(databases.deleteDatabase.mock.calls.map(([name]) => name)).toEqual([
      "tripcanvas.trip:t-1",
      "tripcanvas.page:t-1:p-1",
    ]);
  });

  it("이름 목록을 주지 않는 브라우저에서는 여행 문서만 지운다", async () => {
    const databases = fakeDatabases(null);
    await forgetTripOnDevice("t-1", {
      storage: new MemoryStorage(),
      databases,
    });
    expect(databases.deleteDatabase.mock.calls.map(([name]) => name)).toEqual([
      "tripcanvas.trip:t-1",
    ]);
  });

  it("IndexedDB가 없으면 저장본만 지운다", async () => {
    const storage = new MemoryStorage();
    saveTrip(storage, { trip, participants: [] }, 1);
    await forgetTripOnDevice("t-1", { storage, databases: null });
    expect(readSavedTrip(storage, "t-1")).toBeNull();
  });
});
