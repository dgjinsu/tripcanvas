import { useState, type ReactNode } from "react";
import { formatClock, type ScheduleInput } from "../trip/schedule";
import type { ResolvedLegTime } from "../trip/travelTime";
import type { PlanLeg } from "./routeViews";
import { scheduleTexts, type ScheduleTexts } from "./scheduleViews";
import { TimeField } from "./TimeField";
import "./schedule.css";

/**
 * 한 Day의 시간표(결정 0058, 0061). 동선 위에 시작 시각을, 아래에 하루 요약을 그리고 줄마다의 글을 `children`에 넘긴다.
 * 이동 시간은 사람이 적은 값과 이미 받은 카카오 값만 쓴다. 시각은 저장하지 않는다.
 */
export function DaySchedule({
  input,
  timeOf,
  canEdit,
  onStart,
  children,
}: {
  input: ScheduleInput<PlanLeg>;
  timeOf: (leg: PlanLeg) => ResolvedLegTime;
  canEdit: boolean;
  onStart: (minutes: number | null) => void;
  children: (texts: ScheduleTexts) => ReactNode;
}) {
  // 쓰는 동안 남이 첫 장소에 방문 시각을 적어도 칸을 치우지 않는다. 치던 값이 사라진다.
  const [editing, setEditing] = useState(false);
  const texts = scheduleTexts(input, timeOf);
  const { start, fixed, stays, fromLodging, toLodging } = input;
  const first = fromLodging ? null : (fixed[0] ?? null);
  // 갈 곳이 없는 날에는 칸을 두지 않는다. 이미 적은 시각은 지울 수 있게 보여 준다.
  const planned = stays.length > 0 || (fromLodging && toLodging);
  return (
    <>
      {canEdit &&
        (start !== null || editing || (planned && first === null)) && (
          <TimeField
            label="시작 시각"
            value={start}
            note={
              first !== null
                ? `첫 장소의 방문 시각 ${formatClock(first)}부터 세요`
                : start === null
                  ? "적으면 도착 시각이 나와요"
                  : fromLodging
                    ? "숙소에서 나가는 시각"
                    : "첫 장소에 도착하는 시각"
            }
            onCommit={onStart}
            onFocused={setEditing}
          />
        )}
      {!canEdit && start !== null && planned && (
        <p className="schedule-start">
          <span className="field-label">시작 시각</span>
          <strong>{formatClock(start)}</strong>
        </p>
      )}
      {children(texts)}
      {canEdit && texts.bare && stays.length > 1 && (
        <p className="faint schedule-hint">
          머무는 시간을 적으면 다음 시각을 세어 줘요.
        </p>
      )}
      {(texts.day || texts.long) && (
        <div className="schedule-day">
          {texts.day && <strong>{texts.day}</strong>}
          {texts.missing && <span className="sub">{texts.missing}</span>}
          {texts.long && <span className="schedule-long">{texts.long}</span>}
        </div>
      )}
    </>
  );
}
