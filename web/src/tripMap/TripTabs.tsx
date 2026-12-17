import {
  useId,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { dayColor } from "../trip/dayColors";
import { formatDate, type TripDay } from "../trip/days";
import { DROP_ATTRIBUTES, type RouteDropTarget } from "./routeDrag";
import {
  ALL_TAB,
  CANDIDATES_TAB,
  nextTabIndex,
  tripTabNumbers,
} from "./tabKeys";

/**
 * 전체, Day, 후보 탭. Day 탭에는 확정한 장소가 순서대로 나온다(F-07). 전체 탭은 모든 Day를 이어 보여 준다(결정 0070).
 * 동선 줄을 끄는 동안 탭은 놓을 자리다. Day 탭에 놓으면 그 Day 맨 뒤로, 후보 탭에 놓으면 Day를 뺀다.
 */
export function TripTabs({
  days,
  today,
  selected,
  onSelect: setSelected,
  dropTarget,
  candidates,
  candidateCount,
  renderAll,
  renderDay,
}: {
  days: readonly TripDay[];
  /** 오늘 모드(결정 0049). 있으면 탭을 숨기고 고른 Day(오늘)를 이것으로 그린다 */
  today: ((day: TripDay) => ReactNode) | null;
  selected: number;
  onSelect: (tab: number) => void;
  dropTarget: RouteDropTarget | null;
  candidates: ReactNode;
  candidateCount: number;
  renderAll: () => ReactNode;
  renderDay: (day: TripDay) => ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const day = days.find((d) => d.number === selected);

  const tabs = tripTabNumbers(days);

  // 탭 목록은 Tab 한 번으로 지나가고, 안에서는 화살표와 Home, End로 옮긴다.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      return;
    }
    const next = nextTabIndex(event.key, tabs.indexOf(selected), tabs.length);
    const number = next === null ? undefined : tabs[next];
    if (next === null || number === undefined) {
      return;
    }
    event.preventDefault();
    setSelected(number);
    list.current
      ?.querySelectorAll<HTMLElement>('[role="tab"]')
      .item(next)
      .focus();
  };

  if (today && day) {
    return today(day);
  }
  return (
    <div className="trip-tabs">
      <div
        ref={list}
        className="tabs"
        role="tablist"
        aria-label="Day와 후보"
        onKeyDown={onKeyDown}
      >
        {tabs.includes(ALL_TAB) && (
          <button
            type="button"
            role="tab"
            id={`${id}-tab-${ALL_TAB}`}
            aria-selected={selected === ALL_TAB}
            tabIndex={selected === ALL_TAB ? 0 : -1}
            aria-controls={`${id}-panel`}
            className="tab"
            onClick={() => setSelected(ALL_TAB)}
          >
            전체
          </button>
        )}
        {days.map((d) => (
          <button
            key={d.number}
            type="button"
            role="tab"
            id={`${id}-tab-${d.number}`}
            aria-selected={d.number === selected}
            tabIndex={d.number === selected ? 0 : -1}
            aria-controls={`${id}-panel`}
            className={
              dropTarget?.kind === "day" && dropTarget.day === d.number
                ? "tab tab-day drop-over"
                : "tab tab-day"
            }
            style={{ "--day-color": dayColor(d.number) } as CSSProperties}
            {...{ [DROP_ATTRIBUTES.day]: d.number }}
            onClick={() => setSelected(d.number)}
          >
            Day {d.number}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          id={`${id}-tab-${CANDIDATES_TAB}`}
          aria-selected={selected === CANDIDATES_TAB}
          tabIndex={selected === CANDIDATES_TAB ? 0 : -1}
          aria-controls={`${id}-panel`}
          className={
            dropTarget?.kind === "unscheduled" ? "tab drop-over" : "tab"
          }
          {...{ [DROP_ATTRIBUTES.unscheduled]: "" }}
          onClick={() => setSelected(CANDIDATES_TAB)}
        >
          후보 {candidateCount}
        </button>
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-${selected}`}
        className="trip-tab-panel"
      >
        {day ? (
          <>
            <strong className="day-title">
              Day {day.number} · {formatDate(day.date)}
            </strong>
            {renderDay(day)}
          </>
        ) : selected === ALL_TAB ? (
          renderAll()
        ) : (
          candidates
        )}
      </div>
    </div>
  );
}
