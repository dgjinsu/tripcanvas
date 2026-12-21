import { describe, expect, it } from "vitest";
import { PHOTO_HEAD_BYTES } from "../photos/photoExif";
import { heifWithExif, seoulTiff } from "../test/exifHeif";
import { SEOUL_POSITION, seoulJpeg } from "../test/exifJpeg";
import { keptRanges } from "./shareKeep";
import {
  readSharedPhotoFile,
  readSharedPhotos,
  SHARE_INBOX_CACHE,
  takeSharedPhotos,
  type InboxStorage,
} from "./sharedPhotos";

const ID = "0f8e4c1a-3b2d-4c5e-9f6a-7b8c9d0e1f2a";
const OTHER = "1a2b3c4d-5e6f-4a1b-8c9d-0e1f2a3b4c5d";

/** 서비스 워커가 넣는 것과 같은 모양으로 채운 가짜 Cache Storage */
function inbox(entries: Record<string, BodyInit | object>) {
  const store = new Map<string, () => Response>();
  for (const [key, body] of Object.entries(entries)) {
    store.set(key, () =>
      body instanceof Blob || typeof body === "string"
        ? new Response(body)
        : Response.json(body),
    );
  }
  let exists = true;
  const storage: InboxStorage = {
    has: (name) => Promise.resolve(exists && name === SHARE_INBOX_CACHE),
    open: () =>
      Promise.resolve({
        match: (key: string) => Promise.resolve(store.get(key)?.()),
        delete: (key: string) => Promise.resolve(store.delete(key)),
      }),
  };
  return {
    storage,
    keys: () => [...store.keys()],
    drop: () => (exists = false),
  };
}

const photo = (text: string) => new Blob([text]);

describe("공유받은 사진 꺼내기", () => {
  it("받은 순서로 꺼내고 이 공유의 조각만 지운다", async () => {
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: { count: 2, total: 2 },
      [`/share-inbox/${ID}/0`]: photo("첫"),
      [`/share-inbox/${ID}/1`]: photo("둘"),
      [`/share-inbox/${OTHER}/meta`]: { count: 1, total: 1 },
    });
    const photos = await readSharedPhotos(ID, box.storage);
    expect(photos?.picked).toBe(2);
    expect(await Promise.all(photos?.files.map((f) => f.text()) ?? [])).toEqual(
      ["첫", "둘"],
    );
    expect(box.keys()).toEqual([`/share-inbox/${OTHER}/meta`]);
  });

  it("50장을 넘어 덜어 낸 공유는 공유한 수를 그대로 준다", async () => {
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: { count: 1, total: 57 },
      [`/share-inbox/${ID}/0`]: photo("첫"),
    });
    expect((await readSharedPhotos(ID, box.storage))?.picked).toBe(57);
  });

  it("빠진 조각은 고른 수에서도 뺀다", async () => {
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: { count: 3, total: 60 },
      [`/share-inbox/${ID}/0`]: photo("첫"),
      [`/share-inbox/${ID}/2`]: photo("셋"),
    });
    const photos = await readSharedPhotos(ID, box.storage);
    expect(photos?.files).toHaveLength(2);
    expect(photos?.picked).toBe(59);
  });

  it("없거나 모양이 틀리면 null이고, 틀린 조각도 지운다", async () => {
    expect(await readSharedPhotos(ID, inbox({}).storage)).toBeNull();
    expect(await readSharedPhotos("../meta", inbox({}).storage)).toBeNull();

    const gone = inbox({ [`/share-inbox/${ID}/meta`]: { count: 1, total: 1 } });
    gone.drop();
    expect(await readSharedPhotos(ID, gone.storage)).toBeNull();

    for (const meta of [
      { count: 0, total: 0 },
      { count: 51, total: 51 },
      { count: 2, total: 1 },
      { count: "1", total: 1 },
      "그냥 글",
    ]) {
      const box = inbox({
        [`/share-inbox/${ID}/meta`]: meta,
        [`/share-inbox/${ID}/0`]: photo("첫"),
      });
      expect(await readSharedPhotos(ID, box.storage)).toBeNull();
      expect(box.keys()).toEqual([`/share-inbox/${ID}/0`]);
    }
  });

  it("id마다 한 번만 꺼낸다. 다시 그려도 같은 결과다", async () => {
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: { count: 1, total: 1 },
      [`/share-inbox/${ID}/0`]: photo("첫"),
    });
    const first = takeSharedPhotos(ID, box.storage);
    const second = takeSharedPhotos(ID, box.storage);
    expect(second).toBe(first);
    expect((await first)?.files).toHaveLength(1);
    expect(await takeSharedPhotos(OTHER, undefined)).toBeNull();
  });
});

/** 서비스 워커처럼 위치를 읽는 데 드는 조각만 이어 붙이고 자리를 적는다 */
async function keep(bytes: Uint8Array<ArrayBuffer>) {
  const ranges = await keptRanges(new Blob([bytes]));
  return {
    body: new Blob(ranges.map(([start, end]) => bytes.slice(start, end))),
    info: { size: bytes.length, ranges },
  };
}

const samsungHeic = () =>
  heifWithExif(seoulTiff(), {
    layout: "mdat-first",
    imageBytes: PHOTO_HEAD_BYTES * 3,
  });

describe("공유받은 사진 읽기", () => {
  it("삼성 HEIC는 받아 둔 끝의 조각으로 위치를 읽는다", async () => {
    const heic = await keep(samsungHeic());
    const jpeg = await keep(seoulJpeg());
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: {
        count: 2,
        total: 2,
        photos: [heic.info, jpeg.info],
      },
      [`/share-inbox/${ID}/0`]: heic.body,
      [`/share-inbox/${ID}/1`]: jpeg.body,
    });
    const photos = await readSharedPhotos(ID, box.storage);
    const metas = await Promise.all(
      photos?.files.map((file) => readSharedPhotoFile(file)) ?? [],
    );
    expect(metas.map((meta) => meta.type)).toEqual(["heif", "jpeg"]);
    for (const meta of metas) {
      const position = "position" in meta ? meta.position : null;
      expect(position?.lat).toBeCloseTo(SEOUL_POSITION.lat, 9);
      expect(position?.lng).toBeCloseTo(SEOUL_POSITION.lng, 9);
    }
  });

  it("조각 자리가 없거나 틀리면 앞부분으로 읽는다", async () => {
    const heic = await keep(samsungHeic());
    const jpeg = seoulJpeg();
    const head = heic.body.slice(0, PHOTO_HEAD_BYTES);
    const box = inbox({
      // 옛 서비스 워커는 자리를 적지 않았다.
      [`/share-inbox/${ID}/meta`]: {
        count: 3,
        total: 3,
        photos: [
          null,
          // 길이의 합이 본문과 다르다.
          { size: heic.info.size, ranges: heic.info.ranges.slice(0, 1) },
          // 거꾸로 놓였다.
          { size: heic.info.size, ranges: [...heic.info.ranges].reverse() },
        ],
      },
      [`/share-inbox/${ID}/0`]: new Blob([jpeg]),
      [`/share-inbox/${ID}/1`]: heic.body,
      [`/share-inbox/${ID}/2`]: heic.body,
    });
    const photos = await readSharedPhotos(ID, box.storage);
    const metas = await Promise.all(
      photos?.files.map((file) => readSharedPhotoFile(file)) ?? [],
    );
    expect(metas.map((meta) => meta.type)).toEqual([
      "jpeg",
      "heif-unread",
      "heif-unread",
    ]);
    expect(await readSharedPhotoFile(head)).toEqual({ type: "heif-unread" });
  });

  it("받아 두지 않은 자리를 읽으려 하면 읽지 못함으로 둔다", async () => {
    const file = samsungHeic();
    const box = inbox({
      [`/share-inbox/${ID}/meta`]: {
        count: 1,
        total: 1,
        photos: [{ size: file.length, ranges: [[0, PHOTO_HEAD_BYTES]] }],
      },
      [`/share-inbox/${ID}/0`]: new Blob([file.slice(0, PHOTO_HEAD_BYTES)]),
    });
    const photos = await readSharedPhotos(ID, box.storage);
    const [only] = photos?.files ?? [];
    expect(only && (await readSharedPhotoFile(only))).toEqual({
      type: "heif-unread",
    });
  });
});
