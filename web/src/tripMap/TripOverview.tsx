import type { CSSProperties, ReactNode } from "react";
import { formatKm } from "../geo/distance";
import { dayColor } from "../trip/dayColors";
import { formatDate, type TripDay } from "../trip/days";
import type { ScheduleInput } from "../trip/schedule";
import { DayRoute } from "./DayRoute";
import type { PinRow } from "./pinViews";
import { DROP_ATTRIBUTES, type RouteDropTarget } from "./routeDrag";
import {
  knownMeters,
  type PlanLeg,
  type PlanLegs,
  type PlanSegments,
} from "./routeViews";
import { kakaoLegs, resolveLegTime, type ManualLegTimes } from "./legTimeViews";
import { scheduleTexts } from "./scheduleViews";
import type { TravelTimeStore } from "./travelTimeStore";
import type { GripHandlers, RouteDrag } from "./useRouteDrag";
import { useTravelTimes } from "./useTravelTimes";
import "./overview.css";

/** 전체 일정에 그릴 한 Day */
export interface OverviewDay {
  day: TripDay;
  rows: PinRow[];
  start: PinRow | null;
  end: PinRow | null;
  legs: PlanLegs;
  segments: PlanSegments;
  schedule: ScheduleInput<PlanLeg>;
}

/**
 * 전체 일정(결정 0070). 모든 Day를 한 줄로 이어 보여 준다. 장소는 다른 Day의 줄 사이로도 끌어 옮긴다.
 * 시작 시각, 이동 시간, 하루 요약, 동선 정리는 Day 탭에만 있다. Day 머리를 누르면 그 탭으로 간다.
 * 사람이 적은 이동 시간과 이미 받은 카카오 값으로 시각을 계산하기만 한다. 부르지 않는다.
 */
export function TripOverview({
  days,
  travelTimes,
  legTimes,
  drag,
  onDay,
  onStep,
  renderAdd,
  ...route
}: {
  days: readonly OverviewDay[];
  travelTimes: TravelTimeStore;
  /** 사람이 적은 구간 시간(결정 0104) */
  legTimes: ManualLegTimes;
  selectedId: string | null;
  canEdit: boolean;
  drag: RouteDrag | null;
  grip: (pinId: string, label: string) => GripHandlers;
  onDay: (day: number) => void;
  onStep: (day: number, pinId: string, delta: -1 | 1) => number | null;
  onSelect: (id: string) => void;
  onTime: ((id: string) => void) | undefined;
  onRetry: (row: PinRow) => void;
  /** Day마다 맨 아래에 둘 넣기 단추 */
  renderAdd: (day: number) => ReactNode;
}) {
  const state = useTravelTimes(
    travelTimes,
    kakaoLegs(
      days.flatMap(({ segments }) => [...segments.legs, segments.end]),
      legTimes,
    ),
  );
  return (
    <div className="overview">
      {days.map(({ day, rows, start, end, legs, schedule }) => {
        const number = day.number;
        // 빈 Day는 놓을 줄이 없다. 칸 어디에 놓아도 그 Day로 들어간다.
        const drop = { [DROP_ATTRIBUTES.day]: number };
        return (
          <section
            key={number}
            className={
              isOver(drag?.target ?? null, number)
                ? "overview-day drop-over"
                : "overview-day"
            }
            style={{ "--day-color": dayColor(number) } as CSSProperties}
            aria-label={`Day ${number}`}
            {...(rows.length === 0 ? drop : {})}
          >
            <h2 className="overview-head" {...drop}>
              <button
                type="button"
                title={`Day ${number}만 자세히 보기`}
                onClick={() => onDay(number)}
              >
                <strong>Day {number}</strong>
                <span>{formatDate(day.date)}</span>
                <span className="overview-sum">
                  {sumText(rows.length, knownMeters(legs))}
                </span>
              </button>
            </h2>
            <DayRoute
              {...route}
              compact
              day={number}
              rows={rows}
              start={start}
              end={end}
              legs={legs}
              times={scheduleTexts(schedule, (leg) =>
                resolveLegTime(legTimes, state, leg),
              )}
              color={dayColor(number)}
              drag={drag}
              onStep={(pinId, delta) => onStep(number, pinId, delta)}
            />
            {renderAdd(number)}
          </section>
        );
      })}
    </div>
  );
}

function isOver(target: RouteDropTarget | null, day: number): boolean {
  return target?.kind === "day" && target.day === day;
}

function sumText(places: number, meters: number | null): string {
  return [
    places === 0 ? "비어 있음" : `${places}곳`,
    meters !== null && `직선 ${formatKm(meters)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
