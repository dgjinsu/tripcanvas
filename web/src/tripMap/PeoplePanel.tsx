import { useEffect, useId, useState } from "react";
import type { InviteCodes, Participant } from "../api/endpoints";
import { Avatar } from "../components/ui";
import { inviteLink } from "../trip/links";

/** 참여자 목록과 초대 링크. 지도 오른쪽 패널에 연다 */
export function PeoplePanel({
  participants,
  meId,
  invites,
}: {
  participants: Participant[];
  meId: string;
  /** 만든 사람이면 초대 코드가 있다. 손님이면 null이다 */
  invites: InviteCodes | null;
}) {
  return (
    <>
      <ParticipantsCard participants={participants} meId={meId} />
      {invites !== null && <InviteCard codes={invites} />}
    </>
  );
}

function ParticipantsCard({
  participants,
  meId,
}: {
  participants: Participant[];
  meId: string;
}) {
  const id = useId();
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="section-title">
        참여자 {participants.length}명
      </h2>
      <ul className="people">
        {participants.map((p) => (
          <li key={p.id}>
            <Avatar nickname={p.nickname} color={p.color} />
            <span>{p.nickname}</span>
            {p.owner && <span className="chip">만든 사람</span>}
            {p.id === meId && <span className="chip accent">나</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function InviteCard({ codes }: { codes: InviteCodes }) {
  const id = useId();
  const origin = window.location.origin;
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="section-title">
        초대 링크
      </h2>
      <InviteRow
        label="편집용 링크"
        hint="받은 사람이 같이 고칠 수 있어요."
        url={inviteLink(origin, codes.edit)}
      />
      <InviteRow
        label="보기용 링크"
        hint="받은 사람은 보기만 할 수 있어요."
        url={inviteLink(origin, codes.view)}
      />
    </section>
  );
}

function InviteRow({
  label,
  hint,
  url,
}: {
  label: string;
  hint: string;
  url: string;
}) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);

  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <div className="invite-row">
      <span>
        <strong>{label}</strong> <span className="faint">{hint}</span>
      </span>
      <div className="row">
        <input
          className="input"
          readOnly
          value={url}
          aria-label={label}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="btn primary"
          onClick={() => void copy()}
        >
          {copied === "done" ? "복사했어요" : `${label} 복사`}
        </button>
      </div>
      {copied === "failed" && (
        <span className="field-error">
          복사하지 못했어요. 링크를 직접 골라 복사해 주세요.
        </span>
      )}
    </div>
  );
}
