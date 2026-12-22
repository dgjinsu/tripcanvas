import type { StopClock } from "./scheduleViews";
import "./schedule.css";

/**
 * 동선 줄 맨 앞의 시각 칸(결정 0063). 폭이 같아 시각이 세로로 줄을 맞춘다.
 * 사람이 적은 방문 시각은 굵게, 계산한 시각은 보통 굵기로 쓰고 아래에 `도착`이나 `빨라도`를 붙인다.
 * 낭독기는 이름 옆의 `clock.full`을 읽는다. 여기서는 숨긴다.
 * 시각이 없으면 `미정`이라고 적는다(결정 0070). `onEdit`이 있으면 칸이 단추다.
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
  const text = clock ? (
    <span
      className={clock.fixed ? "stop-time-text fixed" : "stop-time-text"}
      aria-hidden="true"
    >
      <span>{clock.time}</span>
      {/* 띄어쓰기는 보이는 글을 `15:30 도착`으로 떼어 단추 이름과 맞춘다. 세로로 쌓는 칸이라 자리를 차지하지 않는다 */}
      {clock.tag && (
        <>
          {" "}
          <small>{clock.tag}</small>
        </>
      )}
    </span>
  ) : (
    <span className="stop-time-none" aria-hidden="true">
      미정
    </span>
  );
  // 단추 이름에 보이는 글(시각과 꼬리말, `미정`)을 넣는다(결정 0111).
  const shown = clock
    ? clock.tag
      ? `${clock.time} ${clock.tag}`
      : clock.time
    : "미정";
  return onEdit ? (
    <button
      type="button"
      className="stop-time"
      aria-label={`${label} ${shown}, 시간 적기`}
      title="시간 적기"
      onClick={onEdit}
    >
      {text}
    </button>
  ) : (
    <span className="stop-time">{text}</span>
  );
}
