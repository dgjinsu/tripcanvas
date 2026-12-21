import type { ConnectionState } from "../realtime/tripConnection";
import { connectionNotice } from "./connectionNotice";

/**
 * 여행 카드의 실시간 연결 상태. "연결됐어요"는 서버와 문서를 맞췄다는 뜻이지 저장됐다는 뜻은 아니다(결정 0015).
 * 이어져 있으면 낭독기만 읽는다(결정 0070). 일정보다 먼저 눈에 띄지 않게 한다.
 * 끊기거나 서버가 문서를 열지 못하면 숨긴다. 그때는 지도 위 알림 띠(`TripStatus`)가 알린다.
 */
export function ConnectionBadge({
  state,
  offline = false,
}: {
  state: ConnectionState;
  /** 저장본으로 열었다. 그동안은 띠가 알린다(결정 0077) */
  offline?: boolean;
}) {
  // 딱지 글은 권한과 상관없다.
  const notice = connectionNotice(state, true, offline);
  if (notice.kind !== "badge") {
    return null;
  }
  return (
    <div
      className={
        notice.tone === "ok" ? "connection visually-hidden" : "connection"
      }
      role="status"
      aria-label="연결 상태"
    >
      <span className={`chip ${notice.tone}`}>
        <span className="dot" aria-hidden="true" />
        {notice.text}
      </span>
    </div>
  );
}
