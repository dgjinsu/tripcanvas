// 넣기 전 복사본(결정 0079)의 localStorage 키. 기기에서 여행을 지우는 코드가 Yjs를 가져오지 않게 따로 둔다(결정 0110).

const PREFIX = "tripcanvas.copy.";

export function pendingCopyKey(tripId: string): string {
  return PREFIX + tripId;
}
