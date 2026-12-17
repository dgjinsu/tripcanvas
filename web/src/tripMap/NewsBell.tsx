import "./news.css";

/** 새 소식 단추(결정 0067). 넓은 화면은 아바타 옆, 휴대폰은 지도 위 머리줄에 둔다 */
export function NewsBell({
  count,
  open,
  mobile,
  onClick,
}: {
  count: number;
  open: boolean;
  mobile: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={mobile ? "mobile-fab news-bell" : "btn news-bell"}
      aria-label={count > 0 ? `새 소식 ${count}개` : "새 소식"}
      title={mobile ? undefined : "새 소식"}
      aria-expanded={open}
      onClick={onClick}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M18 9a6 6 0 10-12 0c0 6-2.5 7.5-2.5 7.5h17S18 15 18 9z" />
        <path d="M10.2 20a2 2 0 003.6 0" />
      </svg>
      {count > 0 && (
        <span className="news-count" aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
