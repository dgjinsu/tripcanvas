import { useState, useSyncExternalStore } from "react";
import type { Participant } from "../api/endpoints";
import type { Role } from "../auth/participantToken";
import { Dialog } from "../components/Dialog";
import { Notice } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { inviteLink } from "../trip/links";
import { InviteShare } from "./InviteShare";
import { InviteLinkRow, MemberList, type MemberFollow } from "./TripSharing";
import {
  inviteCodeOf,
  ROLE_LABELS,
  type LeaveTool,
  type OwnerTools,
} from "./tripManage";
import { useAsyncAction } from "./useAsyncAction";
import { useIsMobile } from "./useIsMobile";

const ROLES: Role[] = ["EDIT", "VIEW"];

/**
 * 초대와 참여자(시안 W05, 결정 0036). 만든 사람에게는 편집용·보기용 링크와 새로 만들기가 있다.
 * 다른 사람은 참여자 목록만 본다. 초대 코드는 만든 사람의 세션으로만 받기 때문이다.
 * 만든 사람은 고른 링크를 QR 코드, 카카오톡, 휴대폰 공유하기로 보낸다(결정 0107).
 * 만든 사람이 아니면 `여행에서 나가기`가 있다(결정 0085).
 */
export function InviteDialog({
  tripTitle,
  participants,
  meId,
  onlineIds,
  owner,
  follow,
  leave,
  onClose,
}: {
  tripTitle: string;
  participants: readonly Participant[];
  meId: string;
  onlineIds: ReadonlySet<string>;
  owner: OwnerTools | null;
  follow?: MemberFollow;
  /** 있으면 `여행에서 나가기`를 그린다(결정 0085) */
  leave?: LeaveTool;
  onClose: () => void;
}) {
  const renew = useAsyncAction("manage");
  const [renewed, setRenewed] = useState<Role | null>(null);
  const mobile = useIsMobile();

  const renewLink = async (role: Role) => {
    if (!owner) {
      return;
    }
    setRenewed(null);
    if (await renew.run(() => owner.renewInvite(role))) {
      setRenewed(role);
    }
  };

  return (
    <Dialog
      className="invite-dialog"
      title={owner ? "초대" : "참여자"}
      sub={
        owner
          ? `${tripTitle} · 링크를 받은 사람은 로그인 없이 들어와요`
          : `${tripTitle} · 초대 링크는 만든 사람이 보내요`
      }
      onClose={onClose}
    >
      {owner && (
        <>
          <div className="invite-links">
            {ROLES.map((role) => (
              <InviteLinkRow
                key={role}
                role={role}
                code={inviteCodeOf(owner.invites, role)}
              />
            ))}
          </div>
          <InviteShare
            tripTitle={tripTitle}
            links={{
              EDIT: linkOf(owner.invites, "EDIT"),
              VIEW: linkOf(owner.invites, "VIEW"),
            }}
            mobile={mobile}
          />
          <div className="renew-bar">
            <RenewIcon />
            <div className="renew-text">
              <strong>링크 새로 만들기</strong>
              <span className="sub small">
                이전 링크는 막혀요. 이미 들어온 사람은 그대로예요.
              </span>
            </div>
            {ROLES.map((role) => (
              <button
                key={role}
                type="button"
                className="btn small"
                aria-label={`${ROLE_LABELS[role].name} 링크 새로 만들기`}
                disabled={renew.busy}
                onClick={() => void renewLink(role)}
              >
                {ROLE_LABELS[role].name}
              </button>
            ))}
          </div>
          {renew.error !== null && <Notice tone="danger">{renew.error}</Notice>}
          {renewed !== null && (
            <Notice tone="ok">
              {ROLE_LABELS[renewed].name} 링크를 새로 만들었어요. 새 링크를 보내
              주세요.
            </Notice>
          )}
        </>
      )}
      <div className={owner ? "dialog-section" : undefined}>
        <MemberList
          participants={participants}
          meId={meId}
          onlineIds={onlineIds}
          {...(follow ? { follow } : {})}
          {...(owner ? { onRemove: owner.removeParticipant } : {})}
        />
      </div>
      {leave && <LeaveSection tripTitle={tripTitle} leave={leave} />}
    </Dialog>
  );
}

function linkOf(invites: OwnerTools["invites"], role: Role): string | null {
  const code = inviteCodeOf(invites, role);
  return code === null ? null : inviteLink(window.location.origin, code);
}

/** 여행에서 나가기(결정 0085). 한 번 더 묻는다 */
function LeaveSection({
  tripTitle,
  leave,
}: {
  tripTitle: string;
  leave: LeaveTool;
}) {
  const [asking, setAsking] = useState(false);
  // 나가면 이 기기의 저장본을 지운다. 서버에 보내지 못한 변경이 있으면 기다린다.
  const unsent = useSyncExternalStore(leave.subscribeUnsent, leave.hasUnsent);
  const action = useAsyncAction("leave");
  const [zone, handoff] = useFocusHandoff<HTMLElement>();
  return (
    <section ref={zone} className="dialog-section" aria-label="여행에서 나가기">
      {!asking && (
        <div className="row spread">
          <span className="sub small">나가면 이 기기에서 여행이 사라져요.</span>
          <button
            type="button"
            className="btn danger"
            data-focus-next
            onClick={() => {
              handoff();
              action.clearError();
              setAsking(true);
            }}
          >
            여행에서 나가기
          </button>
        </div>
      )}
      {asking && (
        <div
          className="confirm-box"
          role="group"
          aria-label="여행에서 나가기 확인"
          tabIndex={-1}
          data-focus-next
        >
          <strong>‘{tripTitle}’에서 나갈까요?</strong>
          <span>지금 연결이 끊기고 이 이름으로는 다시 들어오지 못해요.</span>
          <span>남긴 핀과 표는 그대로 있어요.</span>
          <span>링크가 있으면 새 이름으로 다시 들어올 수 있어요.</span>
          {unsent && (
            <Notice tone="warn">
              아직 서버에 보내지 못한 변경이 있어요. 연결되어 다 보낸 뒤에 나갈
              수 있어요.
            </Notice>
          )}
          <div className="row">
            <button
              type="button"
              className="btn danger"
              disabled={action.busy || unsent}
              onClick={() => void action.run(leave.run)}
            >
              {action.busy ? "나가는 중이에요" : "나가기"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={action.busy}
              onClick={() => {
                handoff();
                setAsking(false);
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}
      {action.error !== null && <Notice tone="danger">{action.error}</Notice>}
    </section>
  );
}

function RenewIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 11a8 8 0 00-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0014.5 4.5L20 16M20 20v-4h-4" />
    </svg>
  );
}
