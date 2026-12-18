import { useEffect, useRef, type ReactNode } from "react";
import type { ConnectionState } from "../realtime/tripConnection";
import { connectionNotice, type ConnectionNotice } from "./connectionNotice";
import { EyeIcon, SpinnerIcon } from "./StateIcons";
import "./stateScreens.css";

/**
 * 휴대폰에서 화면 가득 연 패널 맨 위의 상태 띠. 패널이 지도 위 띠(`TripStatus`)를 덮어서 여기에 둔다.
 * 이 띠가 있으면 지도 위 띠는 CSS로 숨겨 한 곳에서만 알린다.
 * 핀 페이지는 페이지 문서의 끊김을 스스로 알리므로 `viewOnly`로 권한만 보인다.
 */
export function PanelStatus({
  state,
  canEdit,
  viewOnly = false,
  offline = false,
  onReconnect,
}: {
  state: ConnectionState;
  canEdit: boolean;
  viewOnly?: boolean;
  /** 저장본으로 열었다(결정 0077) */
  offline?: boolean;
  onReconnect: () => void;
}) {
  const notice = connectionNotice(state, canEdit, offline);
  const banner = notice.kind === "banner" && !viewOnly ? notice : null;
  if (banner === null && canEdit) {
    return null;
  }
  return (
    <div className="panel-status">
      {banner && <ConnectionBanner banner={banner} onReconnect={onReconnect} />}
      {!canEdit && (
        <p className="panel-view-only" role="status" aria-label="권한">
          <EyeIcon />
          보기 전용으로 보고 있어요
        </p>
      )}
    </div>
  );
}

/**
 * 지도 위 가운데의 상태 띠. 연결이 끊기면 알림 띠(W50), 보기 권한이면 보기 전용 표시(W51)를 띄운다.
 * 이어져 있는 동안의 연결 상태는 여행 카드의 `ConnectionBadge`가 보여 준다.
 */
export function TripStatus({
  state,
  canEdit,
  offline = false,
  onReconnect,
  onBottom,
  children,
}: {
  state: ConnectionState;
  canEdit: boolean;
  /** 저장본으로 열었다(결정 0077) */
  offline?: boolean;
  onReconnect: () => void;
  /** 띠들의 아래 끝(화면 위에서 px)이 바뀌면 부른다. 띠가 없으면 0이다. 렌더마다 같은 함수여야 한다 */
  onBottom?: (bottom: number) => void;
  /** 그 아래에 둘 띠. 따라가기가 쓴다 */
  children?: ReactNode;
}) {
  const notice = connectionNotice(state, canEdit, offline);
  const banner = notice.kind === "banner" ? notice : null;
  const ref = useRef<HTMLDivElement>(null);
  // 글이 줄을 바꾸면 띠 높이가 달라져서 재어 알린다. jsdom에는 ResizeObserver가 없다.
  useEffect(() => {
    const element = ref.current;
    if (!element || !onBottom || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      // 화면 가득 연 패널이 띠를 숨긴 동안에는 앞의 값을 지킨다. 패널을 닫으며 지도를 옮길 때 쓴다.
      if (element.getClientRects().length === 0) {
        return;
      }
      const { offsetTop, offsetHeight } = element;
      onBottom(offsetHeight === 0 ? 0 : offsetTop + offsetHeight);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onBottom]);
  return (
    <div ref={ref} className="trip-status">
      {banner && <ConnectionBanner banner={banner} onReconnect={onReconnect} />}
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

function ConnectionBanner({
  banner,
  onReconnect,
}: {
  banner: Extract<ConnectionNotice, { kind: "banner" }>;
  onReconnect: () => void;
}) {
  return (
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
  );
}
