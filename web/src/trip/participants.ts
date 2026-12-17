// 참여자 목록에서 고르는 계산. 참여자는 API에서 받는다(결정 0008).

/** 목록에 아직 없는 참여자. 목록을 다시 받는 동안 잠깐 보인다(결정 0008) */
export const UNKNOWN_PERSON = { nickname: "?", color: "#5B6370" };

interface ParticipantLike {
  nickname: string;
  owner: boolean;
}

/**
 * "전에 들어왔어요"에서 고를 수 있는 참여자.
 * 만든 사람은 카카오 로그인으로 들어오므로 뺀다(결정 0009).
 */
export function rejoinCandidates<P extends ParticipantLike>(
  participants: readonly P[],
): P[] {
  return participants.filter((p) => !p.owner);
}

/** "처음 왔어요"에 넣은 이름과 같은 이름의 참여자. 앞뒤 공백은 무시한다. */
export function findSameNickname<P extends ParticipantLike>(
  candidates: readonly P[],
  nickname: string,
): P | undefined {
  const trimmed = nickname.trim();
  return candidates.find((p) => p.nickname.trim() === trimmed);
}
