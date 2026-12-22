import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router";

// 여러 화면이 같이 쓰는 작은 조각이다.

export function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2C8.1 2 5 5 5 8.9 5 14 12 22 12 22s7-8 7-13.1C19 5 15.9 2 12 2z"
        fill="#2563EB"
      />
      <circle cx="12" cy="9" r="2.6" fill="#fff" />
    </svg>
  );
}

/** 지도가 없는 화면의 얇은 머리줄. 왼쪽에 로고, 오른쪽에 계정 같은 것을 둔다. */
export function TopBar({
  children,
  end,
}: {
  children?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <BrandMark />
        트립캔버스
      </Link>
      {children}
      {end !== undefined && <div className="topbar-end">{end}</div>}
    </header>
  );
}

export function Avatar({
  nickname,
  color,
}: {
  nickname: string;
  color: string;
}) {
  return (
    <span className="av" style={{ background: color }} aria-hidden="true">
      {Array.from(nickname.trim())[0] ?? "?"}
    </span>
  );
}

/** 카카오 말풍선. 노란 카카오 단추(`.btn.kakao`)에만 쓴다 */
export function KakaoSymbol() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3C6.5 3 2 6.6 2 11c0 2.8 1.9 5.3 4.7 6.7l-1 3.6c-.1.4.3.7.6.5l4.3-2.8c.5.1.9.1 1.4.1 5.5 0 10-3.6 10-8S17.5 3 12 3z"
        fill="#191919"
      />
    </svg>
  );
}

export function KakaoLoginButton({
  onClick,
}: {
  /** 떠나기 전에 할 일. `preventDefault`하면 가지 않는다(견본 가져오기, 결정 0102) */
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
} = {}) {
  // OAuth 로그인은 페이지를 통째로 옮겨야 한다. 그래서 라우터 링크가 아니라 a를 쓴다.
  return (
    <a
      className="btn kakao"
      href="/oauth2/authorization/kakao"
      onClick={onClick}
    >
      <KakaoSymbol />
      카카오로 시작하기
    </a>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "ok" | "warn" | "danger";
  children: ReactNode;
}) {
  return (
    <div
      className={tone === "info" ? "notice" : `notice ${tone}`}
      role={tone === "danger" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}

export function Loading({ label = "불러오는 중이에요." }: { label?: string }) {
  return (
    <p className="sub" role="status">
      {label}
    </p>
  );
}

/** 패널과 카드의 오른쪽 위에 두는 닫기 단추. 어디서나 같은 모양이다 */
export function CloseButton({
  onClick,
  label = "닫기",
}: {
  onClick: () => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}
