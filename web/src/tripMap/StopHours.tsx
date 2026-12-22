import type { Moment } from "../trip/schedule";
import { hoursWarning } from "../trip/openingHours";
import { usePlaceFacts } from "./placeHours";

/**
 * 동선 줄에서 도착이나 머무는 때가 영업시간 밖이면 알린다(결정 0105).
 * 해외 장소이고 영업시간을 셀 수 있을 때만 그린다. 시각은 그 Day의 자정부터 센 분이다.
 */
export function StopHours({
  osm,
  day,
  visit,
}: {
  osm: string;
  day: number;
  visit: { arrive: Moment | null; depart: Moment | null } | null;
}) {
  const facts = usePlaceFacts(osm);
  const date = facts?.source.days.find((d) => d.number === day)?.date;
  const spans = facts?.hours && date ? facts.hours.spans(date) : null;
  const warning =
    spans && hoursWarning(spans, visit?.arrive ?? null, visit?.depart ?? null);
  return warning ? (
    <span className="schedule-late schedule-hours">{warning}</span>
  ) : null;
}
