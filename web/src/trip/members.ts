// 초대 패널과 여행 설정의 참여자 줄(결정 0036). React를 가져오지 않는 계산이다.

interface MemberLike {
  id: string;
  owner: boolean;
  removed?: boolean;
}

export interface MemberRow<P extends MemberLike> {
  participant: P;
  /** 이 기기의 참여자다 */
  isMe: boolean;
  /** 지금 기기 하나라도 접속해 있다 */
  online: boolean;
}

/**
 * 보여 줄 참여자 줄. 내보낸 사람은 뺀다.
 * 나를 맨 앞에 두고, 나머지는 들어온 순서(API가 준 순서)를 지킨다.
 */
export function buildMemberRows<P extends MemberLike>(
  participants: readonly P[],
  meId: string,
  onlineIds: ReadonlySet<string>,
): MemberRow<P>[] {
  const rows = participants
    .filter((p) => p.removed !== true)
    .map((participant) => ({
      participant,
      isMe: participant.id === meId,
      online: onlineIds.has(participant.id),
    }));
  const me = rows.filter((row) => row.isMe);
  return [...me, ...rows.filter((row) => !row.isMe)];
}

/** 참여자 수와 접속 중인 사람 수. 글: "참여자 4명 · 3명 접속 중" */
export function describeMembers(
  rows: readonly MemberRow<MemberLike>[],
): string {
  const online = rows.filter((row) => row.online).length;
  const head = `참여자 ${rows.length}명`;
  return online > 0 ? `${head} · ${online}명 접속 중` : head;
}

/** 만든 사람만 남을 내보낼 수 있다. 만든 사람 자신은 내보내지 않는다 */
export function canRemoveMember(
  amOwner: boolean,
  participant: MemberLike,
): boolean {
  return amOwner && !participant.owner && participant.removed !== true;
}
