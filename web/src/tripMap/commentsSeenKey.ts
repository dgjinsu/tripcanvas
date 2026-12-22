// 읽은 댓글(결정 0059)의 localStorage 키. 기기에서 여행을 지우는 코드가 Yjs를 가져오지 않게 따로 둔다(결정 0110).

const SEEN_PREFIX = "tripcanvas.commentsSeen.";

export function commentsSeenKey(tripId: string): string {
  return SEEN_PREFIX + tripId;
}
