// 바이트와 localStorage에 둘 글 사이를 바꾼다. Yjs를 가져오지 않아 첫 화면 묶음에서도 쓴다(결정 0110).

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
