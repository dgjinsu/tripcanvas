import type * as Y from "yjs";
import type { InviteCodes } from "../api/endpoints";
import type { TripFormValues } from "../trip/tripForm";
import type { Role } from "../auth/participantToken";

// 만든 사람만 쓰는 여행 관리(결정 0036). 세션으로 부르므로 TripView가 만들어 넘긴다.

export interface OwnerTools {
  /** 지금 열린 초대 코드. 닫은 링크는 null이다 */
  invites: InviteCodes;
  /** 그 권한의 링크를 새로 만든다. 이전 링크는 막힌다 */
  renewInvite: (role: Role) => Promise<void>;
  /** 그 권한의 링크를 닫는다 */
  closeInvite: (role: Role) => Promise<void>;
  /** 참여자를 내보낸다. 끝나면 참여자 목록을 다시 받는다 */
  removeParticipant: (participantId: string) => Promise<void>;
  /** 여행을 지우고 첫 화면으로 간다 */
  deleteTrip: () => Promise<void>;
  /**
   * 여행을 보관하거나(true) 되돌린다(false)(결정 0108). 끝나면 여행 정보를 바꾸고 다른 기기에 알린다.
   * 실패하면 던진다
   */
  setArchived: (archived: boolean) => Promise<void>;
  /** 이 문서를 복사해 새 여행을 만들고 그리로 간다(결정 0079). 실패하면 던진다 */
  copyTrip: (doc: Y.Doc, values: TripFormValues) => Promise<void>;
}

/** 여행에서 나가기(결정 0085). 만든 사람이 아닌 참여자의 초대 다이얼로그가 쓴다 */
export interface LeaveTool {
  /** 나간다. 끝나면 부른 쪽이 화면을 옮긴다. 실패하면 던진다 */
  run: () => Promise<void>;
  /** 서버에 보내지 못한 변경이 있는지. 있으면 나가지 못한다. 나가면 이 기기의 저장본을 지우기 때문이다 */
  hasUnsent: () => boolean;
  subscribeUnsent: (listener: () => void) => () => void;
}

/** `TripView`가 지도 화면에 넘기는 나가기. 지도 화면이 API를 부르는 함수를 넘겨 `LeaveTool`로 바꾼다 */
export interface LeaveFlow {
  run: (callApi: () => Promise<void>) => Promise<void>;
  hasUnsent: () => boolean;
  subscribeUnsent: (listener: () => void) => () => void;
}

export const ROLE_LABELS: Record<Role, { name: string; hint: string }> = {
  EDIT: { name: "편집용", hint: "핀을 넣고 투표할 수 있어요" },
  VIEW: { name: "보기용", hint: "보기만 할 수 있어요" },
};

/** 초대 코드에서 그 권한의 코드를 꺼낸다 */
export function inviteCodeOf(codes: InviteCodes, role: Role): string | null {
  return role === "EDIT" ? codes.edit : codes.view;
}
