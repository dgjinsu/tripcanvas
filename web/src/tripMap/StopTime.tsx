import type { StopClock } from "./scheduleViews";
import "./schedule.css";

function ClockIcon() {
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
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/**
 * 동선 줄 맨 앞의 시각 칸(결정 0063). 폭이 같아 시각이 세로로 줄을 맞춘다.
 * 사람이 적은 방문 시각은 굵게, 계산한 시각은 보통 굵기로 쓰고 아래에 `도착`이나 `빨라도`를 붙인다.
 * 낭독기는 이름 옆의 `clock.full`을 읽는다. 여기서는 숨긴다.
 * `onEdit`이 있으면 칸이 단추다. 시각이 없으면 시계 그림만 있다.
 */
export function StopTime({
  clock,
  label,
  onEdit,
}: {
  clock: StopClock | null;
  label: string;
  onEdit?: (() => void) | undefined;
}) {
  const text = clock && (
    <span
      className={clock.fixed ? "stop-time-text fixed" : "stop-time-text"}
      aria-hidden="true"
    >
      <span>{clock.time}</span>
      {clock.tag && <small>{clock.tag}</small>}
    </span>
  );
  return onEdit ? (
    <button
      type="button"
      className="stop-time"
      aria-label={`${label} 시간 적기`}
      title="시간 적기"
      onClick={onEdit}
    >
      {text ?? <ClockIcon />}
    </button>
  ) : (
    <span className="stop-time">{text}</span>
  );
}
