// 커서 채팅의 글(결정 0056). 보내는 쪽과 받는 쪽이 같은 규칙을 쓴다.

/** 글의 최대 길이. 이모지를 반으로 자르지 않게 코드 포인트로 센다 */
export const CHAT_MAX = 80;

/** 줄바꿈 같은 제어 문자와, 옆의 글까지 순서를 뒤집는 글 방향 문자 */
const UNSAFE =
  /[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu;

/** 보낼 글로 다듬는다. 한글을 조합하는 중에는 입력칸의 maxLength를 넘길 수 있어 여기서도 자른다. 비었으면 null이다 */
export function cleanChat(text: string): string | null {
  const cut = [...text.replace(UNSAFE, " ").trim()]
    .slice(0, CHAT_MAX)
    .join("")
    .trimEnd();
  return cut === "" ? null : cut;
}

/** 받은 글. 글이 아니거나 너무 길면 없는 것으로 본다 */
export function parseChat(value: unknown): string | null {
  // 한 글자가 문자 두 개를 넘지 않는다. 아주 긴 글을 펼치기 전에 거른다.
  if (
    typeof value !== "string" ||
    value.length > CHAT_MAX * 2 ||
    [...value].length > CHAT_MAX
  ) {
    return null;
  }
  return cleanChat(value);
}
