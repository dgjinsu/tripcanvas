// 휴대폰의 공유하기로 받은 사진(결정 0083).
//
// 매니페스트의 share_target은 사진을 `POST /share`로 보낸다. 서비스 워커(sw/sw.js)가 그 요청을 받아
// 사진마다 위치를 읽는 데 드는 조각만(shareKeep.ts) Cache Storage에 두고 `/share?photos={받은 id}`로 다시 연다.
// 이 화면은 그 조각을 한 번 꺼내고 바로 지운다. 사진은 서버로 보내지 않는다.
//
// 아래 이름과 모양은 sw/sw.js와 같아야 한다.
import {
  readPhotoBytes,
  readPhotoFile,
  type PhotoMeta,
} from "../photos/photoExif";
import type { KeptRange } from "./shareKeep";

/** 받은 사진을 잠깐 두는 캐시. 껍데기 캐시(`tripcanvas-shell-`)와 이름이 겹치지 않는다 */
export const SHARE_INBOX_CACHE = "tripcanvas-share";
/**
 * 캐시 안의 주소 앞부분. `{앞부분}{id}/meta`와 `{앞부분}{id}/{0부터 센 번호}`다.
 * 번호의 본문은 그 사진의 조각을 앞에서부터 이어 붙인 것이다. 조각의 자리는 meta의 `photos`에 있다
 */
export const SHARE_INBOX_PATH = "/share-inbox/";
/** 서비스 워커가 한 번에 받아 두는 사진 수. `PHOTO_PICK_MAX`와 같다 */
export const SHARE_INBOX_MAX = 50;

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SharedPhotos {
  /** 사진마다 받아 둔 조각을 이어 붙인 것. 받은 순서다. `readSharedPhotoFile`로 읽는다 */
  files: Blob[];
  /** 공유한 사진 수. 서비스 워커가 덜어 내서 `files`보다 많을 수 있다 */
  picked: number;
}

/** 이 화면이 쓰는 Cache Storage의 일부. 시험에서 바꿔 끼운다 */
export interface InboxStorage {
  has(name: string): Promise<boolean>;
  open(name: string): Promise<{
    match(request: string): Promise<Response | undefined>;
    delete(request: string): Promise<boolean>;
  }>;
}

export function isShareInboxId(id: string): boolean {
  return ID_PATTERN.test(id);
}

/** 받아 둔 사진 하나의 원래 크기와 조각 자리 */
interface KeptPhoto {
  size: number;
  ranges: readonly KeptRange[];
}

interface InboxMeta {
  count: number;
  total: number;
  /** 번호마다 조각 자리. 앞부분만 받던 옛 서비스 워커는 적지 않는다 */
  photos: readonly unknown[];
}

/** 받은 사진의 수. 모양이 틀리면 null이다 */
function readMeta(value: unknown): InboxMeta | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { count, total, photos } = value as Record<string, unknown>;
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(total) ||
    (count as number) < 1 ||
    (count as number) > SHARE_INBOX_MAX ||
    (total as number) < (count as number)
  ) {
    return null;
  }
  return {
    count: count as number,
    total: total as number,
    photos: Array.isArray(photos) ? photos : [],
  };
}

/**
 * 사진 하나의 조각 자리. 앞에서부터 겹치지 않고, 원래 크기 안이며, 길이의 합이 본문과 같아야 한다.
 * 틀리면 null이다. 그때는 본문을 앞부분으로 읽는다
 */
function readKept(value: unknown, bodySize: number): KeptPhoto | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { size, ranges } = value as Record<string, unknown>;
  if (!Number.isSafeInteger(size) || !Array.isArray(ranges)) {
    return null;
  }
  const kept: KeptRange[] = [];
  let at = 0;
  let total = 0;
  for (const range of ranges as unknown[]) {
    if (!Array.isArray(range) || range.length !== 2) {
      return null;
    }
    const [start, end] = range as unknown[];
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      (start as number) < at ||
      (end as number) <= (start as number) ||
      (end as number) > (size as number)
    ) {
      return null;
    }
    kept.push([start as number, end as number]);
    at = end as number;
    total += (end as number) - (start as number);
  }
  if (kept.length === 0 || kept[0]?.[0] !== 0 || total !== bodySize) {
    return null;
  }
  return { size: size as number, ranges: kept };
}

/**
 * 받은 사진을 꺼내고 지운다. 없거나(이미 꺼냈거나 새 공유가 덮었다) 모양이 틀리면 null이다.
 * 다른 id의 사진은 건드리지 않는다. 새 공유를 이 화면보다 늦게 연 화면이 꺼내야 한다
 */
export async function readSharedPhotos(
  id: string,
  storage: InboxStorage,
): Promise<SharedPhotos | null> {
  if (!isShareInboxId(id) || !(await storage.has(SHARE_INBOX_CACHE))) {
    return null;
  }
  const cache = await storage.open(SHARE_INBOX_CACHE);
  const base = `${SHARE_INBOX_PATH}${id}/`;
  const metaResponse = await cache.match(`${base}meta`);
  if (metaResponse === undefined) {
    return null;
  }
  const keys = [`${base}meta`];
  try {
    const meta = readMeta(await metaResponse.json().catch(() => null));
    if (meta === null) {
      return null;
    }
    const files: Blob[] = [];
    for (let i = 0; i < meta.count; i++) {
      keys.push(`${base}${i}`);
      const response = await cache.match(`${base}${i}`);
      if (response !== undefined) {
        const body = await response.blob();
        const kept = readKept(meta.photos[i], body.size);
        if (kept !== null) {
          keptPhotos.set(body, kept);
        }
        files.push(body);
      }
    }
    if (files.length === 0) {
      return null;
    }
    // 서비스 워커가 넣다 만 조각은 고른 수에서도 뺀다. 50장을 넘어 뺀 수만 알린다.
    return { files, picked: meta.total - (meta.count - files.length) };
  } finally {
    // 위치가 든 조각을 오래 두지 않는다. 다시 열면 다시 공유해야 한다.
    await Promise.all(keys.map((key) => cache.delete(key).catch(() => false)));
  }
}

/** 꺼낸 본문마다 조각 자리. 화면이 읽을 때 원래 파일의 자리로 바꾼다 */
const keptPhotos = new WeakMap<Blob, KeptPhoto>();

/**
 * 꺼낸 사진에서 위치를 읽는다. 원래 파일의 자리를 받아 둔 조각에서 찾는다.
 * 받아 두지 않은 자리는 짧게 주어 "읽지 못함"이 된다. 조각 자리를 모르면 본문을 앞부분으로 읽는다
 */
export function readSharedPhotoFile(file: Blob): Promise<PhotoMeta> {
  const kept = keptPhotos.get(file);
  if (kept === undefined) {
    return readPhotoFile(file);
  }
  return readPhotoBytes(kept.size, async (start, end) => {
    let offset = 0;
    for (const [from, to] of kept.ranges) {
      if (start >= from && start < to) {
        const at = offset + start - from;
        const slice = file.slice(at, at + Math.min(end, to) - start);
        return new Uint8Array(await slice.arrayBuffer());
      }
      offset += to - from;
    }
    return new Uint8Array(0);
  });
}

const taken = new Map<string, Promise<SharedPhotos | null>>();

/**
 * `readSharedPhotos`를 id마다 한 번만 부른다. 화면을 다시 그려도(StrictMode 포함) 같은 결과다.
 * 브라우저에 Cache Storage가 없으면 null이다
 */
export function takeSharedPhotos(
  id: string,
  storage: InboxStorage | undefined = globalThis.caches,
): Promise<SharedPhotos | null> {
  let pending = taken.get(id);
  if (pending === undefined) {
    pending =
      storage === undefined
        ? Promise.resolve(null)
        : readSharedPhotos(id, storage).catch(() => null);
    taken.set(id, pending);
  }
  return pending;
}
