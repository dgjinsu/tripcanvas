import type { ReactNode } from "react";
import type { ConnectionState } from "../realtime/tripConnection";
import { connectionNotice } from "./connectionNotice";
import { EyeIcon, SpinnerIcon } from "./StateIcons";
import "./stateScreens.css";

/**
 * 지도 위 가운데의 상태 띠. 연결이 끊기면 알림 띠(W50), 보기 권한이면 보기 전용 표시(W51)를 띄운다.
 * 이어져 있는 동안의 연결 상태는 여행 카드의 `ConnectionBadge`가 보여 준다.
 */
export function TripStatus({
  state,
  canEdit,
  onReconnect,
  children,
}: {
  state: ConnectionState;
  canEdit: boolean;
  onReconnect: () => void;
  /** 그 아래에 둘 띠. 따라가기가 쓴다 */
  children?: ReactNode;
}) {
  const notice = connectionNotice(state, canEdit);
  const banner = notice.kind === "banner" ? notice : null;
  return (
    <div className="trip-status">
      {banner && (
        <div
          className={`offline-banner ${banner.tone}`}
          role="status"
          aria-live="polite"
          aria-label="연결 상태"
        >
          {banner.canReconnect && <SpinnerIcon />}
          <div className="offline-text">
            <strong>{banner.title}</strong>
            <span>{banner.detail}</span>
          </div>
          {banner.canReconnect && (
            <button type="button" className="btn small" onClick={onReconnect}>
              지금 연결
            </button>
          )}
        </div>
      )}
      {!canEdit && (
        <div className="view-only-bar" role="status" aria-label="권한">
          <span className="view-only-pill">
            <EyeIcon />
            보기 전용으로 보고 있어요
          </span>
          <span className="faint">고치려면 편집용 링크로 들어와요.</span>
        </div>
      )}
      {children}
    </div>
  );
}
