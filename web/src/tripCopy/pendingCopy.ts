import type * as Y from "yjs";
import type { KeyValueStorage } from "../auth/tokenStorage";
import { applyTripCopy } from "../collab/tripCopy";

// 새 여행에 아직 넣지 않은 복사본(결정 0079).
//
// 복사하는 화면은 새 여행을 만들고 복사본 바이트를 여기 둔 뒤 그 여행으로 간다.
// 여행 화면은 문서를 열자마자, 기기 저장본과 서버보다 먼저 넣는다(`prepare`).
// 같은 바이트라서 여러 번 넣어도, 다른 창이 함께 넣어도 한 번만 들어간다.
// 이 기기 저장본(IndexedDB)이나 서버가 받은 뒤에 지운다.

const PREFIX = "tripcanvas.copy.";

/** localStorage가 가득 차 쓰지 못한 복사본. 이 창이 열려 있는 동안만 남는다 */
const inMemory = new Map<string, string>();

export function pendingCopyKey(tripId: string): string {
  return PREFIX + tripId;
}

/** 바이트를 localStorage에 둘 글로 바꾼다. 견본 가져오기도 쓴다(결정 0102) */
export function encodeBytes(bytes: Uint8Array): string {
  let text = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(text);
}

/** `encodeBytes`로 만든 글을 바이트로 되돌린다. 틀린 글이면 던진다 */
export function decodeBytes(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

/** 복사본을 둔다. localStorage에 못 쓰면 이 창의 메모리에 둔다 */
export function savePendingCopy(
  storage: KeyValueStorage,
  tripId: string,
  update: Uint8Array,
): void {
  const text = encodeBytes(update);
  inMemory.set(tripId, text);
  try {
    storage.setItem(pendingCopyKey(tripId), text);
  } catch {
    // 메모리에 둔 것으로 이 창에서 넣는다. 바로 그 여행으로 가므로 대개 충분하다.
  }
}

export function hasPendingCopy(
  storage: KeyValueStorage,
  tripId: string,
): boolean {
  return (
    inMemory.has(tripId) || storage.getItem(pendingCopyKey(tripId)) !== null
  );
}

/**
 * 둔 복사본이 있으면 문서에 넣고 true를 돌려준다. 지우지는 않는다.
 * 읽을 수 없는 값이면 지우고 false다. 다시 넣어도 같은 결과라서 매번 불러도 된다.
 */
export function applyPendingCopy(
  storage: KeyValueStorage,
  tripId: string,
  doc: Y.Doc,
): boolean {
  const text =
    storage.getItem(pendingCopyKey(tripId)) ?? inMemory.get(tripId) ?? null;
  if (text === null) {
    return false;
  }
  try {
    applyTripCopy(doc, decodeBytes(text));
    return true;
  } catch {
    clearPendingCopy(storage, tripId);
    return false;
  }
}

export function clearPendingCopy(
  storage: KeyValueStorage,
  tripId: string,
): void {
  inMemory.delete(tripId);
  storage.removeItem(pendingCopyKey(tripId));
}
