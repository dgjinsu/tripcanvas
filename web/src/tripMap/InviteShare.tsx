import { useState } from "react";
import type { Role } from "../auth/participantToken";
import { KakaoSymbol, Notice } from "../components/ui";
import { inviteMessage } from "../invite/inviteMessage";
import { sendKakaoInvite, useKakaoShare } from "../invite/kakaoShare";
import { QrCode } from "../invite/QrCode";
import { canWebShare, webShare } from "../invite/webShare";
import { ROLE_LABELS } from "./tripManage";

const ROLES: Role[] = ["EDIT", "VIEW"];

/**
 * 초대 링크 보내기(결정 0107). 보낼 링크를 고르고 QR 코드, 카카오톡, 휴대폰 공유하기로 보낸다.
 * 데스크톱은 QR 코드를 늘 보여 준다. 휴대폰은 공유하기를 먼저 두고 QR 코드는 눌러서 편다.
 * 카카오 키가 없거나 SDK를 못 불러오면 카카오톡 단추만 빠진다. 열린 링크가 없으면 그리지 않는다.
 */
export function InviteShare({
  tripTitle,
  links,
  mobile,
}: {
  tripTitle: string;
  /** 권한마다 초대 링크. 닫힌 링크는 null이다 */
  links: Readonly<Record<Role, string | null>>;
  mobile: boolean;
}) {
  const openRoles = ROLES.filter((role) => links[role] !== null);
  const [picked, setPicked] = useState<Role>("EDIT");
  const [qrShown, setQrShown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const kakao = useKakaoShare(openRoles.length > 0);

  // 고른 링크가 닫히면 열린 다른 링크를 보낸다.
  const role = links[picked] !== null ? picked : openRoles[0];
  const url = role === undefined ? null : links[role];
  if (role === undefined || url === null) {
    return null;
  }
  const roleName = ROLE_LABELS[role].name;
  const message = inviteMessage(tripTitle, role);
  const qrLabel = `${roleName} 링크 QR 코드`;

  const pick = (next: Role) => {
    setPicked(next);
    setError(null);
  };

  const sendKakao = () => {
    if (!kakao) {
      return;
    }
    setError(null);
    try {
      sendKakaoInvite(kakao, message, url);
    } catch {
      setError("카카오톡을 열지 못했어요. 링크를 복사해 보내 주세요.");
    }
  };

  const shareOut = async () => {
    setError(null);
    const result = await webShare({ title: tripTitle, text: message, url });
    if (result === "failed") {
      setError("공유하지 못했어요. 링크를 복사해 보내 주세요.");
    }
  };

  const rolePicker = (
    <div className="segment" role="group" aria-label="보낼 링크">
      {ROLES.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === role}
          disabled={links[option] === null}
          onClick={() => pick(option)}
        >
          {ROLE_LABELS[option].name}
        </button>
      ))}
    </div>
  );

  const kakaoButton = kakao && (
    <button
      type="button"
      className="btn kakao"
      aria-label={`${roleName} 링크를 카카오톡으로 보내기`}
      onClick={sendKakao}
    >
      <KakaoSymbol />
      카카오톡으로 보내기
    </button>
  );

  const errorNotice = error !== null && <Notice tone="danger">{error}</Notice>;

  if (mobile) {
    return (
      <section className="invite-share mobile" aria-label="링크 보내기">
        <strong className="invite-share-title">보낼 링크</strong>
        {rolePicker}
        <div className="invite-share-actions">
          {canWebShare() && (
            <button
              type="button"
              className="btn primary large"
              aria-label={`${roleName} 링크 공유하기`}
              onClick={() => void shareOut()}
            >
              <ShareIcon />
              공유하기
            </button>
          )}
          {kakaoButton}
          <button
            type="button"
            className="btn large"
            aria-expanded={qrShown}
            onClick={() => setQrShown(!qrShown)}
          >
            <QrIcon />
            {qrShown ? "QR 코드 접기" : "QR 코드 보기"}
          </button>
        </div>
        {qrShown && (
          <figure className="invite-qr">
            <QrCode text={url} label={qrLabel} size={200} />
            <figcaption>
              옆 사람이 휴대폰 카메라로 찍으면 {roleName} 링크가 열려요
            </figcaption>
          </figure>
        )}
        {errorNotice}
      </section>
    );
  }

  return (
    <section className="invite-share" aria-label="링크 보내기">
      <div className="invite-share-main">
        <strong className="invite-share-title">보낼 링크</strong>
        {rolePicker}
        {kakaoButton}
        {errorNotice}
      </div>
      <figure className="invite-qr">
        <QrCode text={url} label={qrLabel} size={120} />
        <figcaption>휴대폰 카메라로 찍으면 {roleName} 링크가 열려요</figcaption>
      </figure>
    </section>
  );
}

function ShareIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
    </svg>
  );
}

function QrIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <path d="M14 14h3v3M21 14v7h-4M14 18v3" />
    </svg>
  );
}
