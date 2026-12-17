import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { dayColor } from "../trip/dayColors";
import { formatDate, type TripDay } from "../trip/days";
import { formatClock, formatMinutes } from "../trip/schedule";
import { DayPicks } from "./DayPicks";
import { StaySection } from "./StaySection";
import { VisitTimeSection } from "./VisitTimeSection";

type Field = "day" | "time" | "stay";

const DAY_MINUTES = 24 * 60;

/**
 * 핀 카드의 일정(결정 0072). 날짜, 방문 시각, 머무는 시간의 지금 값을 세 칸에 크게 보여 준다.
 * 칸을 누르면 그 값을 고치는 자리가 아래에 열린다. 한 번에 하나만 연다.
 */
export function PlanSection({
  day,
  days,
  arriveAt,
  stay,
  canEdit,
  focusTime,
  onSetDay,
  onArriveAt,
  onStay,
  children,
}: {
  /** Day를 정하지 않았으면 null이다 */
  day: number | null;
  days: readonly TripDay[];
  /** 자정부터 센 분 */
  arriveAt: number | null;
  /** 머무는 시간(분) */
  stay: number | null;
  canEdit: boolean;
  /** 방문 시각 칸을 열고 초점을 줄 때마다 다른 수. 없으면 열지 않는다 */
  focusTime?: number | undefined;
  onSetDay: (day: number | null) => void;
  onArriveAt: (at: number | null) => void;
  onStay: (minutes: number | null) => void;
  /** 날짜를 고치는 자리 아래에 둘 것. 확정한 사람과 되돌리기 */
  children?: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState<Field | null>(null);
  // 동선의 시각 칸을 누르면 카드가 이미 열려 있어도 방문 시각을 연다. 초점은 VisitTimeSection이 옮긴다.
  const [seenFocus, setSeenFocus] = useState<number | undefined>(undefined);
  if (focusTime !== seenFocus) {
    setSeenFocus(focusTime);
    if (focusTime !== undefined) {
      setOpen("time");
    }
  }

  const date = days.find((d) => d.number === day)?.date;
  const leave = arriveAt !== null && stay !== null ? arriveAt + stay : null;
  const tile = (
    field: Field,
    label: string,
    value: string | null,
    note: string | null,
    style?: CSSProperties,
  ) => {
    const content = (
      <>
        <span className="plan-label">{label}</span>
        <span className={value === null ? "plan-none" : "plan-value"}>
          {value ?? "미정"}
        </span>
        {note && <span className="plan-note">{note}</span>}
      </>
    );
    return canEdit ? (
      <button
        type="button"
        className="plan-tile"
        style={style}
        aria-expanded={open === field}
        aria-controls={open === field ? `${id}-edit` : undefined}
        onClick={() => setOpen(open === field ? null : field)}
      >
        {content}
      </button>
    ) : (
      <div className="plan-tile" style={style}>
        {content}
      </div>
    );
  };

  return (
    <>
      <div className="plan-tiles">
        {tile(
          "day",
          "날짜",
          day === null ? null : `Day ${day}`,
          date ? formatDate(date) : null,
          day === null
            ? undefined
            : ({ "--plan-day": dayColor(day) } as CSSProperties),
        )}
        {tile(
          "time",
          "방문 시각",
          arriveAt === null ? null : formatClock(arriveAt),
          null,
        )}
        {tile(
          "stay",
          "머무는 시간",
          stay === null ? null : formatMinutes(stay),
          leave !== null && leave < DAY_MINUTES
            ? `${formatClock(leave)}까지`
            : null,
        )}
      </div>
      {canEdit && open !== null && (
        <div id={`${id}-edit`} className="plan-edit">
          {open === "day" && (
            <>
              <div role="group" aria-label="Day">
                <DayPicks days={days} current={day} onPick={onSetDay} />
              </div>
              {children}
            </>
          )}
          {open === "time" && (
            <VisitTimeSection
              at={arriveAt}
              focus={focusTime}
              onCommit={onArriveAt}
            />
          )}
          {open === "stay" && <StaySection minutes={stay} onCommit={onStay} />}
        </div>
      )}
      {!canEdit && children}
    </>
  );
}
