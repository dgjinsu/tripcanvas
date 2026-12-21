// 휴대폰의 공유하기로 받은 사진(결정 0083).
//
// 매니페스트의 share_target은 사진을 `POST /share`로 보낸다. 서비스 워커(sw/sw.js)가 그 요청을 받아
// 사진마다 앞 256KB만 Cache Storage에 두고 `/share?photos={받은 id}`로 다시 연다.
// 이 화면은 그 조각을 한 번 꺼내고 바로 지운다. 사진은 서버로 보내지 않는다.
//
// 아래 이름과 모양은 sw/sw.js와 같아야 한다.

/** 받은 사진을 잠깐 두는 캐시. 껍데기 캐시(`tripcanvas-shell-`)와 이름이 겹치지 않는다 */
export const SHARE_INBOX_CACHE = "tripcanvas-share";
/** 캐시 안의 주소 앞부분. `{앞부분}{id}/meta`와 `{앞부분}{id}/{0부터 센 번호}`다 */
export const SHARE_INBOX_PATH = "/share-inbox/";
/** 서비스 워커가 한 번에 받아 두는 사진 수. `PHOTO_PICK_MAX`와 같다 */
export const SHARE_INBOX_MAX = 50;

const ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SharedPhotos {
  /** 사진마다 앞부분만 든 조각. 받은 순서다 */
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

/** 받은 사진의 수. 모양이 틀리면 null이다 */
function readMeta(value: unknown): { count: number; total: number } | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { count, total } = value as Record<string, unknown>;
  if (
    !Number.isInteger(count) ||
    !Number.isInteger(total) ||
    (count as number) < 1 ||
    (count as number) > SHARE_INBOX_MAX ||
    (total as number) < (count as number)
  ) {
    return null;
  }
  return { count: count as number, total: total as number };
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
        files.push(await response.blob());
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
