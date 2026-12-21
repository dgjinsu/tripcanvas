import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { KeyValueStorage } from "../auth/tokenStorage";
import { createKakaoPin, readPins } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import { makeToken } from "../test/helpers";
import { copyNotes, copyTitle, copyTrip } from "./copyTrip";
import {
  applyPendingCopy,
  clearPendingCopy,
  hasPendingCopy,
  pendingCopyKey,
  savePendingCopy,
} from "./pendingCopy";

const trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2026-03-14",
  endDate: "2026-03-16",
  region: "부산",
  country: "KR",
  timeZone: "",
};

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    key: (i) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  };
}

function source() {
  const doc = new Y.Doc();
  const ctx = { participantId: "p-old", origin: "test" };
  const a = createKakaoPin(doc, { placeId: "1", query: "국제시장" }, ctx);
  const b = createKakaoPin(doc, { placeId: "2", query: "부산타워" }, ctx);
  confirmPin(doc, a, 1, ctx);
  confirmPin(doc, b, 3, ctx);
  return doc;
}

describe("copyTitle", () => {
  it("제목 뒤에 복사본을 붙이고 길면 앞을 자른다", () => {
    expect(copyTitle(" 부산 ")).toBe("부산 복사본");
    const long = "가".repeat(100);
    expect(copyTitle(long)).toHaveLength(100);
    expect(copyTitle(long).endsWith(" 복사본")).toBe(true);
  });
});

describe("copyTrip", () => {
  it("새 여행을 만들고 토큰과 복사본을 둔다. 복사본의 만든 사람은 새 여행의 나다", async () => {
    const storage = memoryStorage();
    const token = makeToken({ trip: "t-2", sub: "p-new" });
    const createTrip = vi.fn(() =>
      Promise.resolve({
        trip: { ...trip, id: "t-2" },
        participantToken: token,
      }),
    );
    const values = { ...trip, title: "새 부산", endDate: "2026-03-15" };
    const created = await copyTrip(source(), values, {
      loadSourceTrip: () => Promise.resolve(trip),
      createTrip,
      storage,
    });
    expect(created.trip.id).toBe("t-2");
    expect(createTrip).toHaveBeenCalledWith(values);
    expect(storage.getItem("tripcanvas.token.t-2")).toBe(token);
    expect(hasPendingCopy(storage, "t-2")).toBe(true);

    const doc = new Y.Doc();
    expect(applyPendingCopy(storage, "t-2", doc)).toBe(true);
    expect(readPins(doc).map((p) => p.createdBy)).toEqual(["p-new", "p-new"]);
    // 새 기간은 2일이라 Day 3의 장소는 Day 없는 확정 장소다.
    expect(readRoute(doc, 2).unscheduled).toHaveLength(1);
  });

  it("여행을 만들지 못하면 아무것도 두지 않고 던진다", async () => {
    const storage = memoryStorage();
    await expect(
      copyTrip(source(), trip, {
        loadSourceTrip: () => Promise.resolve(trip),
        createTrip: () => Promise.reject(new Error("down")),
        storage,
      }),
    ).rejects.toThrow("down");
    expect(storage.length).toBe(0);
  });

  it("Day는 다시 받은 여행의 기간으로 나눈다. 그사이 남이 기간을 늘렸어도 Day 4의 장소가 남는다", async () => {
    const doc = new Y.Doc();
    const ctx = { participantId: "p-old", origin: "test" };
    const late = createKakaoPin(doc, { placeId: "4", query: "광안리" }, ctx);
    confirmPin(doc, late, 4, ctx);
    const storage = memoryStorage();
    const longer = { ...trip, endDate: "2026-03-17" };
    const loadSourceTrip = vi.fn(() => Promise.resolve(longer));
    await copyTrip(doc, longer, {
      loadSourceTrip,
      createTrip: () =>
        Promise.resolve({
          trip: { ...longer, id: "t-2" },
          participantToken: makeToken({ trip: "t-2", sub: "p-new" }),
        }),
      storage,
    });
    expect(loadSourceTrip).toHaveBeenCalledOnce();
    const copied = new Y.Doc();
    applyPendingCopy(storage, "t-2", copied);
    const route = readRoute(copied, 4);
    expect(route.days.get(4)).toHaveLength(1);
    expect(route.unscheduled).toHaveLength(0);
  });

  it("다시 받지 못하면 여행을 만들지 않는다", async () => {
    const storage = memoryStorage();
    const createTrip = vi.fn();
    await expect(
      copyTrip(source(), trip, {
        loadSourceTrip: () => Promise.reject(new Error("down")),
        createTrip,
        storage,
      }),
    ).rejects.toThrow("down");
    expect(createTrip).not.toHaveBeenCalled();
    expect(storage.length).toBe(0);
  });
});

describe("copyNotes", () => {
  it("넣는 것과 빠지는 것을 알린다", () => {
    const doc = source();
    expect(copyNotes(doc, trip, trip).warnings).toEqual([]);
    const short = copyNotes(doc, trip, { ...trip, endDate: "2026-03-14" });
    expect(short.lines[0]).toContain("장소 2곳");
    expect(short.warnings).toEqual([
      "새 기간이 짧아서 Day 3의 장소 1곳은 Day를 정하지 않은 확정 장소로 들어가요.",
    ]);
  });
});

describe("pendingCopy", () => {
  it("같은 복사본을 두 창이 넣어도 한 번만 들어가고, 지우면 다시 넣지 않는다", () => {
    const storage = memoryStorage();
    const update = (() => {
      const doc = new Y.Doc();
      createKakaoPin(
        doc,
        { placeId: "1", query: "국제시장" },
        { participantId: "p", origin: "test" },
      );
      return Y.encodeStateAsUpdate(doc);
    })();
    savePendingCopy(storage, "t-2", update);
    const a = new Y.Doc();
    const b = new Y.Doc();
    applyPendingCopy(storage, "t-2", a);
    applyPendingCopy(storage, "t-2", b);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    expect(readPins(a)).toHaveLength(1);

    clearPendingCopy(storage, "t-2");
    expect(hasPendingCopy(storage, "t-2")).toBe(false);
    expect(applyPendingCopy(storage, "t-2", new Y.Doc())).toBe(false);
  });

  it("깨진 값은 지우고 넣지 않는다", () => {
    const storage = memoryStorage();
    storage.setItem(pendingCopyKey("t-3"), "AQID");
    expect(applyPendingCopy(storage, "t-3", new Y.Doc())).toBe(false);
    expect(storage.getItem(pendingCopyKey("t-3"))).toBeNull();
  });

  it("localStorage가 가득 차도 이 창에서는 넣는다", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    const doc = new Y.Doc();
    createKakaoPin(
      doc,
      { placeId: "1", query: "국제시장" },
      { participantId: "p", origin: "test" },
    );
    savePendingCopy(storage, "t-4", Y.encodeStateAsUpdate(doc));
    const target = new Y.Doc();
    expect(applyPendingCopy(storage, "t-4", target)).toBe(true);
    expect(readPins(target)).toHaveLength(1);
    clearPendingCopy(storage, "t-4");
  });
});
