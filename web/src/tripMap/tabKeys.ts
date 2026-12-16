/** 탭 목록에서 이 키로 옮겨 갈 자리. 끝에서는 반대쪽 끝으로 돈다. 탭을 옮기는 키가 아니면 null이다 */
export function nextTabIndex(
  key: string,
  current: number,
  count: number,
): number | null {
  switch (key) {
    case "ArrowRight":
      return (current + 1) % count;
    case "ArrowLeft":
      return (current - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
