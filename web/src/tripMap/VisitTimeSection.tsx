import { useEffect, useRef } from "react";
import { formatClock } from "../trip/schedule";
import { TimeField } from "./TimeField";
import "./schedule.css";

/** 핀 카드의 방문 시각(결정 0061). 예약처럼 그 시각에 가기로 한 때를 적는다 */
export function VisitTimeSection({
  at,
  canEdit,
  focus = 0,
  onCommit,
}: {
  /** 자정부터 센 분 */
  at: number | null;
  canEdit: boolean;
  /** 동선의 시계 단추로 열면 누를 때마다 다른 수다. 0이면 초점을 옮기지 않는다 */
  focus?: number;
  onCommit: (at: number | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // 카드가 길어 이 칸이 아래에 가려진다. 패널이 초점을 받은 다음에 옮긴다.
  useEffect(() => {
    if (focus > 0) {
      box.current?.scrollIntoView({ block: "center" });
      box.current?.querySelector("input")?.focus({ preventScroll: true });
    }
  }, [focus]);
  if (!canEdit) {
    return at === null ? null : (
      <div className="pin-section">
        <span className="field-label">방문 시각</span>
        <span>{formatClock(at)}</span>
      </div>
    );
  }
  return (
    <div ref={box} className="pin-section">
      <TimeField
        label="방문 시각"
        value={at}
        note={at === null ? "예약처럼 시각이 정해진 곳에 적어요" : ""}
        onCommit={onCommit}
      >
        {at !== null && (
          <button
            type="button"
            className="category-pick"
            aria-label="방문 시각 지우기"
            onClick={() => {
              // 단추가 사라지며 초점을 잃으면 이어 친 글자가 단축키로 눌린다.
              box.current?.querySelector("input")?.focus();
              onCommit(null);
            }}
          >
            지우기
          </button>
        )}
      </TimeField>
    </div>
  );
}
