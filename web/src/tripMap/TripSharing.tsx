import { useEffect, useState, type ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import type { Role } from "../auth/participantToken";
import { Avatar, Notice } from "../components/ui";
import { inviteLink } from "../trip/links";
import {
  buildMemberRows,
  canRemoveMember,
  describeMembers,
} from "../trip/members";
import "./sharing.css";
import { ROLE_LABELS } from "./tripManage";
import { useAsyncAction } from "./useAsyncAction";

// 초대 다이얼로그(W05)와 여행 설정(W43)이 같이 쓰는 조각(결정 0036).

/** 권한 표시. 편집용은 연필, 보기용은 눈 */
export function RoleBadge({ role }: { role: Role }) {
  return (
    <span className={role === "EDIT" ? "role-badge edit" : "role-badge"}>
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {role === "EDIT" ? (
          <path d="M4 20h4L19 9l-4-4L4 16z" />
        ) : (
          <>
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
          </>
        )}
      </svg>
      {ROLE_LABELS[role].name}
    </span>
  );
}

/**
 * 초대 링크 한 줄. 링크 칸과 복사 단추가 있다. 닫힌 링크면 칸 대신 안내를 보여 준다.
 * `actions`는 복사 단추 뒤에 붙는다(여행 설정의 새로 만들기와 켜기·끄기).
 */
export function InviteLinkRow({
  role,
  code,
  actions,
}: {
  role: Role;
  code: string | null;
  actions?: ReactNode;
}) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const label = `${ROLE_LABELS[role].name} 링크`;
  const url = code === null ? null : inviteLink(window.location.origin, code);

  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  // 링크가 바뀌면 복사했다는 표시를 지운다.
  const [shown, setShown] = useState(url);
  if (shown !== url) {
    setShown(url);
    setCopied(null);
  }

  const copy = async () => {
    if (url === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <div className="invite-link">
      <div className="row">
        <RoleBadge role={role} />
        <span className="sub small">{ROLE_LABELS[role].hint}</span>
      </div>
      <div className="invite-link-line">
        {url === null ? (
          <span className="invite-closed">
            링크가 닫혀 있어요. 새로 만들 때까지 아무도 들어오지 못해요.
          </span>
        ) : (
          <>
            <input
              className="input"
              readOnly
              value={url}
              aria-label={label}
              onFocus={(e) => e.target.select()}
            />
            <button
              type="button"
              className="btn"
              aria-label={`${label} 복사`}
              onClick={() => void copy()}
            >
              <CopyIcon />
              {copied === "done" ? "복사했어요" : "복사"}
            </button>
          </>
        )}
        {actions}
      </div>
      {copied === "failed" && (
        <span className="field-error">
          복사하지 못했어요. 링크를 직접 골라 복사해 주세요.
        </span>
      )}
    </div>
  );
}

function CopyIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" />
    </svg>
  );
}

/** 참여자 목록에서 따라가기 */
export interface MemberFollow {
  /** 지금 따라가는 참여자 id */
  leaderId: string | null;
  onToggle: (participantId: string) => void;
}

/**
 * 참여자 목록. 접속 중인지와 만든 사람을 보여 준다. 내보낸 사람은 빠진다.
 * 만든 사람이 보면 다른 사람 줄에 `내보내기`가 있다. 한 번 더 물은 뒤 내보낸다.
 */
export function MemberList({
  participants,
  meId,
  onlineIds,
  onRemove,
  follow,
}: {
  participants: readonly Participant[];
  meId: string;
  onlineIds: ReadonlySet<string>;
  /** 만든 사람이면 있다. 실패하면 던진다 */
  onRemove?: (participantId: string) => Promise<void>;
  /** 있으면 접속 중인 다른 사람 줄에 `따라가기`가 있다(결정 0048) */
  follow?: MemberFollow;
}) {
  const rows = buildMemberRows(participants, meId, onlineIds);
  const [asking, setAsking] = useState<string | null>(null);
  const [removedName, setRemovedName] = useState<string | null>(null);
  const action = useAsyncAction("manage");
  const asked = rows.find((row) => row.participant.id === asking);

  const remove = async (participant: Participant) => {
    if (!onRemove) {
      return;
    }
    const done = await action.run(() => onRemove(participant.id));
    if (done) {
      setAsking(null);
      setRemovedName(participant.nickname);
    }
  };

  return (
    <div className="members">
      <strong className="members-title">{describeMembers(rows)}</strong>
      <ul className="member-list">
        {rows.map(({ participant, isMe, online }) => (
          <li key={participant.id} className="member">
            <Avatar nickname={participant.nickname} color={participant.color} />
            <div className="member-name">
              <span className="member-nickname">
                {participant.nickname}
                {isMe && <span className="sub small"> (나)</span>}
              </span>
              <span className="member-status">
                <i
                  className={online ? "dot online" : "dot"}
                  aria-hidden="true"
                />
                {online ? "접속 중" : "지금 없음"}
              </span>
            </div>
            {participant.owner && <span className="sub small">만든 사람</span>}
            {/* 준비물과 가계부의 인원에 들지 않는 까닭을 알린다(결정 0103) */}
            {participant.role === "VIEW" && (
              <span className="sub small">보기 전용</span>
            )}
            {follow && online && !isMe && (
              <button
                type="button"
                className="btn small"
                aria-label={
                  follow.leaderId === participant.id
                    ? `${participant.nickname} 화면 그만 따라가기`
                    : `${participant.nickname} 화면 따라가기`
                }
                onClick={() => follow.onToggle(participant.id)}
              >
                {follow.leaderId === participant.id
                  ? "그만 따라가기"
                  : "따라가기"}
              </button>
            )}
            {onRemove && canRemoveMember(true, participant) && (
              <button
                type="button"
                className="btn danger small"
                aria-label={`${participant.nickname} 내보내기`}
                aria-expanded={asking === participant.id}
                disabled={action.busy}
                onClick={() => {
                  action.clearError();
                  setRemovedName(null);
                  setAsking(asking === participant.id ? null : participant.id);
                }}
              >
                내보내기
              </button>
            )}
          </li>
        ))}
      </ul>
      {asked && onRemove && (
        <div className="confirm-box" role="group" aria-label="내보내기 확인">
          <strong>{asked.participant.nickname}님을 내보낼까요?</strong>
          <span>지금 연결이 끊기고 이 이름으로는 다시 들어오지 못해요.</span>
          <span>남긴 핀과 표는 그대로 있어요.</span>
          <span>
            링크가 있으면 새 이름으로 들어올 수 있어요. 막으려면 링크도 새로
            만들어요.
          </span>
          <div className="row">
            <button
              type="button"
              className="btn danger"
              disabled={action.busy}
              onClick={() => void remove(asked.participant)}
            >
              {action.busy ? "내보내는 중이에요" : "내보내기"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={action.busy}
              onClick={() => setAsking(null)}
            >
              취소
            </button>
          </div>
        </div>
      )}
      {action.error !== null && <Notice tone="danger">{action.error}</Notice>}
      {removedName !== null && (
        <Notice tone="ok">{removedName}님을 내보냈어요.</Notice>
      )}
    </div>
  );
}
