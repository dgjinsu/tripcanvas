import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Trip } from "../api/endpoints";
import { formatDateRange } from "../trip/days";

function HeadIcon({ children }: { children: ReactNode }) {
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
      {children}
    </svg>
  );
}

/**
 * 여행 제목, 기간, 지역. 일정이 먼저 보이게 두 줄로 줄이고 단추는 그림만 둔다(결정 0070).
 * 편집 권한이나 만든 사람이면 `설정`으로 여행 설정을 연다(결정 0033, 0036). 내보내기는 누구나 한다.
 * 여행 기록(결정 0082)도 누구나 미리 본다. 링크는 다이얼로그 안에서 만든 사람만 만든다.
 */
export function TripHeader({
  trip,
  status,
  onExport,
  onRecap,
  onOpenSettings,
}: {
  trip: Trip;
  /** 기간 옆의 연결 상태. 이어져 있으면 보이지 않는다 */
  status: ReactNode;
  onExport: () => void;
  onRecap: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <div className="trip-head">
      <Link className="trip-back" to="/" aria-label="내 여행" title="내 여행">
        <HeadIcon>
          <path d="M15 5l-7 7 7 7" />
        </HeadIcon>
      </Link>
      <div className="trip-head-text">
        <h1 className="trip-title">{trip.title}</h1>
        <div className="trip-head-sub">
          <span>{formatDateRange(trip.startDate, trip.endDate)}</span>
          <span aria-hidden="true">·</span>
          <span>{trip.region}</span>
          {status}
        </div>
      </div>
      <div className="trip-head-buttons">
        <button
          type="button"
          className="btn"
          aria-label="일정 내보내기"
          title="내보내기"
          onClick={onExport}
        >
          <HeadIcon>
            <path d="M12 15V3M8 7l4-4 4 4M5 13v7h14v-7" />
          </HeadIcon>
        </button>
        <button
          type="button"
          className="btn"
          aria-label="여행 기록"
          title="여행 기록"
          onClick={onRecap}
        >
          <HeadIcon>
            <path d="M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4" />
            <circle cx="15.5" cy="8.5" r="1.5" />
          </HeadIcon>
        </button>
        {onOpenSettings && (
          <button
            type="button"
            className="btn"
            aria-label="설정"
            title="설정"
            onClick={onOpenSettings}
          >
            <HeadIcon>
              <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="8" cy="17" r="2" />
            </HeadIcon>
          </button>
        )}
      </div>
    </div>
  );
}
