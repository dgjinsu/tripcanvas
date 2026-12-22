// 참여자 목록에서 고르는 계산. 참여자는 API에서 받는다(결정 0008).

import type { Role } from "../auth/participantToken";

/** 목록에 아직 없는 참여자. 목록을 다시 받는 동안 잠깐 보인다(결정 0008) */
export const UNKNOWN_PERSON = { nickname: "?", color: "#5B6370" };

/**
 * 나간 사람과 내보낸 사람을 그리는 색. 모르는 사람과 같은 회색이다(결정 0091).
 * 그 사람이 쓰던 색은 새 참여자가 고를 수 있다. 남은 표와 글이 새 사람 것처럼 보이지 않게 한다.
 */
export const GONE_COLOR = UNKNOWN_PERSON.color;

/**
 * 나간 사람과 내보낸 사람(`removed`)의 색을 회색으로 바꾼다(결정 0091).
 * 여행 화면은 참여자 목록을 받자마자 이것을 거친다. 아바타, 표, 댓글, 소식이 모두 이 색을 쓴다.
 */
export function grayOutGone<P extends { color: string; removed?: boolean }>(
  participants: readonly P[],
): P[] {
  return participants.map((p) =>
    p.removed === true && p.color !== GONE_COLOR
      ? { ...p, color: GONE_COLOR }
      : p,
  );
}

/**
 * 같이 가는 사람이다(결정 0103). 내보내거나 나가지 않았고, 보기 링크로만 들어온 사람이 아니다.
 * 준비물의 각자 인원과 맡은 사람 고르기, 가계부의 `모두`와 사람 고르기가 쓴다.
 * `role`이 없으면 편집으로 본다. 이 결정 전의 API 서버와 이 기기에 저장한 여행 정보에는 없다.
 * 보는 사람의 토큰 권한은 보지 않는다. 누가 보든 같은 수가 나온다.
 */
export function isTraveler(person: {
  removed?: boolean;
  role?: Role;
}): boolean {
  return person.removed !== true && person.role !== "VIEW";
}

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
