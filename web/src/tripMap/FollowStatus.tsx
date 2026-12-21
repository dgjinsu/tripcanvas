import type { CSSProperties } from "react";
import type { FollowState } from "../presence/followSession";
import "./follow.css";
import { followersText, stoppedText } from "./followText";

const colorOf = (color: string) =>
  ({ "--follow-color": color }) as CSSProperties;

/** 따라가는 동안 지도에 두르는 그 사람 색 테두리 */
export function FollowFrame({ leader }: { leader: FollowState["leader"] }) {
  return leader ? (
    <div
      className="follow-frame"
      style={colorOf(leader.color)}
      aria-hidden="true"
    />
  ) : null;
}

/** 지도 위 가운데의 따라가기 띠. 누구를 따라가는지, 누가 나를 따라오는지, 왜 멈췄는지 */
export function FollowStatus({
  state,
  onStop,
}: {
  state: FollowState;
  onStop: () => void;
}) {
  const { leader, stopped } = state;
  const watching = followersText(state.followers);
  const note = stoppedText(stopped);
  if (!leader && watching === null && note === null) {
    return null;
  }
  return (
    <div className="follow-status" role="status" aria-label="따라가기">
      {leader && (
        <div className="follow-bar" style={colorOf(leader.color)}>
          <span>
            {leader.nickname} 화면을 따라가는 중
            <span className="follow-hint"> · 지도를 움직이면 멈춤</span>
          </span>
          <button type="button" className="follow-stop" onClick={onStop}>
            그만 따라가기
          </button>
        </div>
      )}
      {note !== null && <div className="follow-note">{note}</div>}
      {watching !== null && <div className="follow-note">{watching}</div>}
    </div>
  );
}
