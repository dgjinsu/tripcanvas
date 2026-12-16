import { useState } from "react";
import type { Participant } from "../api/endpoints";
import type { Role } from "../auth/participantToken";
import { Dialog } from "../components/Dialog";
import { Notice } from "../components/ui";
import { InviteLinkRow, MemberList, type MemberFollow } from "./TripSharing";
import { inviteCodeOf, ROLE_LABELS, type OwnerTools } from "./tripManage";
import { useAsyncAction } from "./useAsyncAction";

const ROLES: Role[] = ["EDIT", "VIEW"];

/**
 * 초대와 참여자(시안 W05, 결정 0036). 만든 사람에게는 편집용·보기용 링크와 새로 만들기가 있다.
 * 다른 사람은 참여자 목록만 본다. 초대 코드는 만든 사람의 세션으로만 받기 때문이다.
 */
export function InviteDialog({
  tripTitle,
  participants,
  meId,
  onlineIds,
  owner,
  follow,
  onClose,
}: {
  tripTitle: string;
  participants: readonly Participant[];
  meId: string;
  onlineIds: ReadonlySet<string>;
  owner: OwnerTools | null;
  follow?: MemberFollow;
  onClose: () => void;
}) {
  const renew = useAsyncAction("manage");
  const [renewed, setRenewed] = useState<Role | null>(null);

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
    </Dialog>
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
