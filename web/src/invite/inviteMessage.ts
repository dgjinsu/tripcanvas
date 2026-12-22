// 초대 링크를 보낼 때 함께 가는 글(결정 0107). 카카오톡 메시지와 휴대폰 공유하기가 같이 쓴다.

import type { Role } from "../auth/participantToken";

/** 카카오톡 텍스트 메시지에 보이는 글의 최대 길이(카카오 메시지 템플릿 문서) */
export const KAKAO_TEXT_MAX = 200;

const ROLE_LINES: Record<Role, string> = {
  EDIT: "장소를 넣고 투표할 수 있어요.",
  VIEW: "여행을 볼 수 있어요.",
};

const LAST_LINE = "로그인 없이 닉네임만 정하면 들어와요.";

/**
 * 초대 글. `‘제목’에 초대해요.`, 권한 안내, 로그인 안내 세 줄이다. 링크는 넣지 않는다.
 * 200자를 넘으면 제목을 줄이고 `…`을 붙인다. 길이는 글자(코드 포인트)로 센다.
 */
export function inviteMessage(tripTitle: string, role: Role): string {
  const build = (title: string) =>
    `‘${title}’에 초대해요.\n${ROLE_LINES[role]}\n${LAST_LINE}`;
  const title = tripTitle.trim();
  const full = build(title);
  const over = Array.from(full).length - KAKAO_TEXT_MAX;
  if (over <= 0) {
    return full;
  }
  const chars = Array.from(title);
  // `…` 한 글자를 더 붙이므로 하나 더 뺀다.
  return build(`${chars.slice(0, chars.length - over - 1).join("")}…`);
}
