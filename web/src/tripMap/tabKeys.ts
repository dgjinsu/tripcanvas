/** 후보 탭의 번호. Day는 1부터라 겹치지 않는다 */
export const CANDIDATES_TAB = 0;
/** 전체 일정 탭의 번호(결정 0070) */
export const ALL_TAB = -1;

/** 여행 카드의 탭. 하루짜리 여행은 그날이 전체라 전체 탭을 두지 않는다 */
export function tripTabNumbers(days: readonly { number: number }[]): number[] {
  return [
    ...(days.length > 1 ? [ALL_TAB] : []),
    ...days.map((day) => day.number),
    CANDIDATES_TAB,
  ];
}

/** 보여 줄 탭. 기간이 줄어 고른 Day가 없어졌으면 마지막 Day다 */
export function shownTab(
  days: readonly { number: number }[],
  picked: number,
): number {
  return tripTabNumbers(days).includes(picked)
    ? picked
    : (days.at(-1)?.number ?? CANDIDATES_TAB);
}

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
