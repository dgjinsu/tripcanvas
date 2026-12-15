// Day 색(docs/mockups/design-rules.md의 '색'). 지도에서 채운 색은 Day를 뜻한다(결정 0006).
// 시안은 Day 1~3만 정했다. Day 4부터는 참여자 색 가운데 흰 글자와 4.5:1을 넘는 색을 이어 쓴다.
// 그래도 모자라면 처음부터 다시 쓴다.

export const DAY_COLORS: readonly string[] = [
  "#2563EB",
  "#C2410C",
  "#7048E8",
  "#047857",
  "#0E7490",
  "#B45309",
  "#DB2777",
];

/** Day 번호(1부터)의 색 */
export function dayColor(day: number): string {
  const index =
    (((day - 1) % DAY_COLORS.length) + DAY_COLORS.length) % DAY_COLORS.length;
  return DAY_COLORS[index] ?? DAY_COLORS[0]!;
}
