// 참여자 색 6개(docs/mockups/design-rules.md). 한 여행 안에서 겹치지 않는다.

export interface ParticipantColor {
  value: string;
  name: string;
}

export const PARTICIPANT_COLORS: readonly ParticipantColor[] = [
  { value: "#2563EB", name: "파랑" },
  { value: "#DB2777", name: "분홍" },
  { value: "#047857", name: "초록" },
  { value: "#B45309", name: "주황" },
  { value: "#7048E8", name: "보라" },
  { value: "#0E7490", name: "청록" },
];

/** 만든 사람의 색. 서버가 여행을 만들 때 만든 사람에게 주는 색(`ParticipantColor.OWNER`)과 같다. */
export const OWNER_COLOR = "#2563EB";

/** 색을 비교할 때 대소문자를 무시한다. */
export function sameColor(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase();
}

/** 아직 아무도 쓰지 않는 색. 정해진 순서를 지킨다. */
export function availableColors(
  participants: readonly { color: string }[],
): ParticipantColor[] {
  return PARTICIPANT_COLORS.filter(
    (c) => !participants.some((p) => sameColor(p.color, c.value)),
  );
}

export function colorName(value: string): string {
  return PARTICIPANT_COLORS.find((c) => sameColor(c.value, value))?.name ?? "";
}
