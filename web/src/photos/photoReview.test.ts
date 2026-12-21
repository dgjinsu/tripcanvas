import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addCandidates } from "../collab/candidates";
import { readPins, type PinWriteContext } from "../collab/pins";
import { tripMaps } from "../collab/tripDoc";
import { createTripUndo } from "../collab/undo";
import type { PhotoMeta } from "./photoExif";
import {
  createPhotoReview,
  isPhotoDone,
  photoNotes,
  photoRowToPin,
  type PhotoRow,
} from "./photoReview";

/** 파일 대신 읽을 값을 그대로 넣은 Blob */
function photo(meta: PhotoMeta): Blob {
  return new Blob([JSON.stringify(meta)]);
}

const fakeRead = async (file: Blob): Promise<PhotoMeta> =>
  JSON.parse(await file.text()) as PhotoMeta;

const SEA = {
  type: "jpeg",
  position: { lat: 35.1587, lng: 129.1604 },
  takenAt: "2026-12-18T10:00:00",
} as const;
const MARKET = {
  type: "jpeg",
  position: { lat: 35.0975, lng: 129.0306 },
  takenAt: "2026-12-19T15:00:00",
} as const;

describe("사진 확인 단계", () => {
  it("읽고 묶어 줄을 만든다. 이름은 찍은 날이고 모두 체크해 둔다", async () => {
    const review = createPhotoReview({ read: fakeRead });
    const done = review.pick(
      [
        photo(SEA),
        photo(MARKET),
        photo({ type: "heif-unread" }),
        photo({ type: "jpeg", position: null, takenAt: null }),
      ],
      "food",
    );
    expect(review.getState().phase).toBe("reading");
    await done;
    const state = review.getState();
    expect(state.phase).toBe("review");
    expect(state.picked).toBe(4);
    expect(state.skipped).toEqual({
      noLocation: 1,
      abroad: 0,
      heifUnread: 1,
      unknown: 0,
    });
    expect(
      state.rows.map((r) => [r.name, r.category, r.include, r.result]),
    ).toEqual([
      ["12월 18일 사진", "food", true, null],
      ["12월 19일 사진", "food", true, null],
    ]);
  });

  it("50장을 넘으면 앞의 50장만 읽고 뺀 수를 알린다", async () => {
    let reads = 0;
    const review = createPhotoReview({
      read: (file) => {
        reads++;
        return fakeRead(file);
      },
    });
    await review.pick(Array.from({ length: 52 }, () => photo(SEA)));
    expect(reads).toBe(50);
    expect(review.getState()).toMatchObject({ picked: 52, dropped: 2 });
    expect(review.getState().rows[0]?.count).toBe(50);
  });

  it("공유로 덜어 받은 사진은 고른 수를 따로 받아 뺀 수를 센다", async () => {
    const review = createPhotoReview({ read: fakeRead });
    await review.pick(
      Array.from({ length: 50 }, () => photo(SEA)),
      "other",
      57,
    );
    expect(review.getState()).toMatchObject({ picked: 57, dropped: 7 });
    expect(photoNotes(review.getState())[0]).toBe(
      "한 번에 50장까지 읽어요. 뒤의 7장은 읽지 않았어요.",
    );
  });

  it("읽기가 던지면 그 사진만 모르는 형식으로 센다", async () => {
    const review = createPhotoReview({
      read: (file) =>
        file.size === 0 ? Promise.reject(new Error("x")) : fakeRead(file),
    });
    await review.pick([new Blob([]), photo(SEA)]);
    expect(review.getState().skipped.unknown).toBe(1);
    expect(review.getState().rows).toHaveLength(1);
  });

  it("다시 고르거나 처음으로 돌아가면 늦게 온 결과를 버린다", async () => {
    let release: () => void = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const review = createPhotoReview({
      read: async (file) => {
        const meta = await fakeRead(file);
        if (meta.type === "jpeg" && meta.takenAt === SEA.takenAt) {
          await slow;
        }
        return meta;
      },
    });
    const first = review.pick([photo(SEA)]);
    expect(await review.pick([photo(MARKET)])).toBe(true);
    release();
    expect(await first).toBe(false);
    expect(review.getState().rows.map((r) => r.name)).toEqual([
      "12월 19일 사진",
    ]);

    const third = review.pick([photo(MARKET)]);
    review.reset();
    await third;
    expect(review.getState().phase).toBe("idle");
  });

  it("이름은 100자에서 자르고, 넣은 결과를 적으면 끝난 결과가 된다", async () => {
    const review = createPhotoReview({ read: fakeRead });
    await review.pick([photo(SEA), photo(MARKET)]);
    const [a, b] = review.getState().rows as [PhotoRow, PhotoRow];
    review.setName(a.key, "가".repeat(120));
    review.setCategory(a.key, "sight");
    review.setInclude(b.key, false);
    const changed = review.getState().rows[0] as PhotoRow;
    expect(changed.name).toHaveLength(100);
    expect(photoRowToPin(changed)).toMatchObject({ category: "sight" });

    review.markAdded([a.key], [{ status: "created", pinId: "p1" }]);
    expect(isPhotoDone(review.getState())).toBe(false);
    review.markAdded([b.key], [{ status: "created", pinId: "p2" }]);
    expect(isPhotoDone(review.getState())).toBe(true);
  });
});

describe("사진 자리를 핀으로 넣기", () => {
  function ctx(
    participantId: string,
    origin: PinWriteContext["origin"],
  ): PinWriteContext {
    let n = 0;
    return {
      participantId,
      origin,
      now: () => 1000,
      newId: () => `${participantId}-pin-${++n}`,
    };
  }

  function sync(a: Y.Doc, b: Y.Doc): void {
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
  }

  async function rowsOf(...metas: PhotoMeta[]): Promise<PhotoRow[]> {
    const review = createPhotoReview({ read: fakeRead });
    await review.pick(metas.map(photo));
    return [...review.getState().rows];
  }

  it("고른 자리를 한 트랜잭션에서 직접 핀으로 넣고 되돌리기 한 번에 모두 사라진다", async () => {
    const doc = new Y.Doc();
    const undo = createTripUndo(doc);
    let transactions = 0;
    doc.on("afterTransaction", () => transactions++);
    const rows = await rowsOf(SEA, MARKET);

    const results = addCandidates(
      doc,
      rows.map(photoRowToPin),
      ctx("u1", undo.origin),
    );
    expect(transactions).toBe(1);
    expect(results.map((r) => r.status)).toEqual(["created", "created"]);
    expect(
      readPins(doc).map((p) => [
        p.kind,
        p.name,
        p.kind === "dropped" ? p.position : null,
      ]),
    ).toEqual([
      ["dropped", "12월 18일 사진", SEA.position],
      ["dropped", "12월 19일 사진", MARKET.position],
    ]);

    undo.undo();
    expect(readPins(doc)).toEqual([]);
  });

  it("두 사람이 같은 사진 자리를 동시에 넣으면 핀이 둘씩 남고 두 문서가 같다", async () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const rows = await rowsOf(SEA);

    addCandidates(a, rows.map(photoRowToPin), ctx("u1", "a"));
    addCandidates(b, rows.map(photoRowToPin), ctx("u2", "b"));
    sync(a, b);

    expect(tripMaps(a).pins.toJSON()).toEqual(tripMaps(b).pins.toJSON());
    expect(
      readPins(a)
        .map((p) => p.id)
        .sort(),
    ).toEqual(["u1-pin-1", "u2-pin-1"]);
    expect(readPins(a).every((p) => p.kind === "dropped")).toBe(true);
  });

  it("합친 뒤 내 되돌리기는 내가 넣은 핀만 지운다", async () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    const undoA = createTripUndo(a);
    const undoB = createTripUndo(b);
    const rows = await rowsOf(SEA, MARKET);

    addCandidates(a, rows.map(photoRowToPin), ctx("u1", undoA.origin));
    addCandidates(
      b,
      rows.slice(0, 1).map(photoRowToPin),
      ctx("u2", undoB.origin),
    );
    sync(a, b);
    expect(undoA.undo()).toBe(true);
    sync(a, b);

    expect(readPins(a).map((p) => p.id)).toEqual(["u2-pin-1"]);
    expect(tripMaps(a).pins.toJSON()).toEqual(tripMaps(b).pins.toJSON());
  });
});

describe("넣지 못한 사진 알림", () => {
  it("까닭마다 한 줄씩 알린다", async () => {
    const review = createPhotoReview({ read: fakeRead });
    await review.pick([
      ...Array.from({ length: 51 }, () =>
        photo({ type: "jpeg", position: null, takenAt: null }),
      ),
    ]);
    expect(photoNotes(review.getState())).toEqual([
      "한 번에 50장까지 읽어요. 뒤의 1장은 읽지 않았어요.",
      "위치가 없는 사진 50장은 넣지 않았어요.",
    ]);
    await review.pick([
      photo({
        type: "jpeg",
        position: { lat: 35.68, lng: 139.77 },
        takenAt: null,
      }),
      photo({ type: "heif-unread" }),
      photo({ type: "unknown" }),
    ]);
    expect(photoNotes(review.getState())).toEqual([
      "한국 밖에서 찍은 사진 1장은 넣지 않았어요. 지도가 국내만 보여 줘요.",
      "HEIC 사진 1장은 위치를 읽지 못했어요. JPEG로 바꿔 골라 주세요.",
      "위치를 읽을 수 없는 파일 1장은 넣지 않았어요.",
    ]);
  });

  it("공유받은 사진은 고른 적이 없으니 바꿔 고르라고 하지 않는다 (결정 0091)", async () => {
    const review = createPhotoReview({ read: fakeRead });
    await review.pick([
      photo({ type: "heif-unread" }),
      photo({ type: "heif-unread" }),
      photo({ type: "unknown" }),
    ]);
    expect(photoNotes(review.getState(), "share")).toEqual([
      "HEIC 사진 2장은 위치를 읽지 못했어요. 그 장소는 여행 화면에서 검색해 넣어 주세요.",
      "위치를 읽을 수 없는 파일 1장은 넣지 않았어요.",
    ]);
    expect(photoNotes(review.getState(), "pick")[0]).toBe(
      "HEIC 사진 2장은 위치를 읽지 못했어요. JPEG로 바꿔 골라 주세요.",
    );
  });
});
