import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { NewTrip } from "../api/endpoints";
import { readComments } from "../collab/comments";
import { openTripSnapshot } from "../collab/demoImport";
import { addExpense } from "../collab/expenses";
import { readPins } from "../collab/pins";
import { readRoute } from "../collab/route";
import { tripMaps } from "../collab/tripDoc";
import { readVotes } from "../collab/votes";
import { makeToken } from "../test/helpers";
import { applyPendingCopy, clearPendingCopy } from "../tripCopy/pendingCopy";
import {
  clearDemoImport,
  DEMO_IMPORT_KEY,
  DEMO_IMPORT_TTL_MS,
  demoImportFormValues,
  demoImportNotes,
  hasDemoImport,
  importDemo,
  readDemoImport,
  saveDemoImport,
} from "./demoImport";
import { createMemoryStorage, demoSearchPlaces } from "./demoServices";
import { DEMO_PARTICIPANTS, demoTrip, ME, seedDemo } from "./demoTrip";

// 견본을 이 기기에 담고, 로그인한 뒤 새 여행으로 옮긴다(결정 0102).

const NOW = Date.parse("2026-12-22T03:00:00Z");
const NAMES = Object.fromEntries(
  DEMO_PARTICIPANTS.map((person) => [person.id, person.nickname]),
);

function demo() {
  const doc = new Y.Doc();
  seedDemo(doc, NOW);
  return { doc, trip: demoTrip(NOW) };
}

function saved() {
  const storage = createMemoryStorage();
  const { doc, trip } = demo();
  const ok = saveDemoImport(storage, {
    trip,
    doc,
    me: ME,
    names: NAMES,
    places: demoSearchPlaces(),
    now: NOW,
  });
  expect(ok).toBe(true);
  return { storage, doc, trip };
}

function json(doc: Y.Doc) {
  return Object.fromEntries(
    Object.entries(tripMaps(doc)).map(
      ([name, map]: [string, Y.Map<unknown>]) => [name, map.toJSON()],
    ),
  );
}

afterEach(() => {
  clearPendingCopy(createMemoryStorage(), "t-new");
});

describe("견본 담기", () => {
  it("담은 견본을 그대로 읽는다", () => {
    const { storage, doc, trip } = saved();
    const snapshot = readDemoImport(storage, NOW + 60_000);
    expect(snapshot).not.toBeNull();
    expect(snapshot?.trip).toEqual({
      title: "부산 2박 3일",
      startDate: trip.startDate,
      endDate: trip.endDate,
      region: "부산",
    });
    expect(snapshot?.me).toBe(ME);
    expect(snapshot?.names["demo-minji"]).toBe("민지(견본)");
    expect(snapshot?.places["demo-태종대"]).toEqual({
      name: "태종대",
      position: { lat: 35.0516, lng: 129.0872 },
    });
    expect(json(openTripSnapshot(snapshot?.doc ?? new Uint8Array()))).toEqual(
      json(doc),
    );
    expect(hasDemoImport(storage, NOW)).toBe(true);
  });

  it("하루가 지나면 버리고 지운다", () => {
    const { storage } = saved();
    expect(readDemoImport(storage, NOW + DEMO_IMPORT_TTL_MS)).toBeNull();
    expect(storage.getItem(DEMO_IMPORT_KEY)).toBeNull();
  });

  it("틀린 값은 버리고 지운다", () => {
    const storage = createMemoryStorage();
    for (const text of [
      "{",
      "null",
      JSON.stringify({ v: 2, savedAt: NOW }),
      JSON.stringify({
        v: 1,
        savedAt: NOW,
        trip: { title: "t", startDate: "2027-01-02", endDate: "2027-01-01" },
        me: ME,
        names: {},
        places: {},
        doc: "AAA=",
      }),
    ]) {
      storage.setItem(DEMO_IMPORT_KEY, text);
      expect(readDemoImport(storage, NOW)).toBeNull();
      expect(storage.getItem(DEMO_IMPORT_KEY)).toBeNull();
    }
  });

  it("이 기기에 쓰지 못하면 false다", () => {
    const { doc, trip } = demo();
    const full = {
      ...createMemoryStorage(),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    expect(
      saveDemoImport(full, {
        trip,
        doc,
        me: ME,
        names: NAMES,
        places: {},
        now: NOW,
      }),
    ).toBe(false);
  });

  it("지우면 없다", () => {
    const { storage } = saved();
    clearDemoImport(storage);
    expect(hasDemoImport(storage, NOW)).toBe(false);
  });
});

describe("importDemo", () => {
  it("새 여행을 만들고 옮길 바이트를 여행 복사 자리에 둔 뒤 담은 견본을 지운다", async () => {
    const { storage } = saved();
    const snapshot = readDemoImport(storage, NOW);
    if (snapshot === null) {
      throw new Error("담은 견본이 없다");
    }
    const source = openTripSnapshot(snapshot.doc);
    const values = demoImportFormValues(snapshot);
    const asked: NewTrip[] = [];
    const created = await importDemo(source, snapshot, values, {
      createTrip: (trip) => {
        asked.push(trip);
        return Promise.resolve({
          trip: { id: "t-new", ...trip },
          participantToken: makeToken({ trip: "t-new", sub: "p-new" }),
        });
      },
      storage,
      now: () => NOW,
    });

    expect(created.trip.id).toBe("t-new");
    expect(asked).toEqual([
      {
        title: "부산 2박 3일",
        startDate: snapshot.trip.startDate,
        endDate: snapshot.trip.endDate,
        region: "부산",
        country: "KR",
        timeZone: "",
      },
    ]);
    expect(storage.getItem("tripcanvas.token.t-new")).not.toBeNull();
    expect(storage.getItem(DEMO_IMPORT_KEY)).toBeNull();

    const doc = new Y.Doc();
    expect(applyPendingCopy(storage, "t-new", doc)).toBe(true);
    // 지운 이기대공원을 뺀 견본의 장소와 자리가 모두 들어온다.
    expect(readPins(doc)).toHaveLength(readPins(source).length);
    const gamcheon = readPins(doc).find((pin) => pin.name === "감천문화마을");
    expect(readRoute(doc, 3).days.get(1)).toContain(gamcheon?.id);
    // 견본에서 나는 감천문화마을에 투표했다. 그 표만 남는다.
    expect(
      readVotes(doc)
        .get(gamcheon?.id ?? "")
        ?.map((voter) => voter.participantId),
    ).toEqual(["p-new"]);
    // 견본의 댓글은 모두 친구가 썼다.
    expect(readComments(doc).size).toBe(0);
    expect(JSON.stringify(json(doc))).not.toContain("demo-");
  });

  it("여행을 만들지 못하면 담은 견본을 남긴다", async () => {
    const { storage } = saved();
    const snapshot = readDemoImport(storage, NOW);
    if (snapshot === null) {
      throw new Error("담은 견본이 없다");
    }
    await expect(
      importDemo(
        openTripSnapshot(snapshot.doc),
        snapshot,
        demoImportFormValues(snapshot),
        {
          createTrip: () => Promise.reject(new Error("서버가 꺼졌다")),
          storage,
        },
      ),
    ).rejects.toThrow("서버가 꺼졌다");
    expect(storage.getItem(DEMO_IMPORT_KEY)).not.toBeNull();
  });

  it("안내는 옮길 것과 짧아진 기간에 빠지는 것을 적는다", () => {
    const { storage } = saved();
    const snapshot = readDemoImport(storage, NOW);
    if (snapshot === null) {
      throw new Error("담은 견본이 없다");
    }
    const source = openTripSnapshot(snapshot.doc);
    const values = demoImportFormValues(snapshot);
    const notes = demoImportNotes(source, snapshot, values);
    expect(notes.lines[0]).toMatch(/^장소 \d+곳, 준비물 3개, 가계부 0줄을/);
    expect(notes.lines[1]).toBe(
      "내 표 1개와 내 댓글 0개도 옮겨요. 견본 친구의 표와 댓글은 옮기지 않아요.",
    );
    expect(notes.warnings).toEqual([]);

    const short = demoImportNotes(source, snapshot, {
      ...values,
      endDate: values.startDate,
    });
    expect(short.warnings[0]).toMatch(/^새 기간이 짧아서 Day 2, Day 3의 장소/);
    expect(short.warnings.some((line) => line.includes("가계부"))).toBe(false);

    addExpense(
      source,
      {
        text: "택시",
        money: { currency: "KRW", amount: 12_000, rate: 1 },
        payer: ME,
        sharers: [ME],
        day: 3,
      },
      { origin: "test" },
    );
    expect(demoImportNotes(source, snapshot, values).warnings).toEqual([]);
    expect(
      demoImportNotes(source, snapshot, {
        ...values,
        endDate: values.startDate,
      }).warnings,
    ).toContain("새 기간이 짧아서 가계부 1줄은 Day를 빼고 옮겨요.");
  });
});
