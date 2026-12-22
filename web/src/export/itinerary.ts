// 내보낼 일정(결정 0065). 글, 인쇄, 캘린더 파일이 모두 이 값으로 만든다. React 없이 계산만 한다.
// 내보낸 글과 파일은 남는 것이라 카카오에서 받은 값(이름, 주소, 좌표, 이동 시간)을 넣을 수 없다(결정 0007).
// 그래서 화면이 찾은 장소(`places`)와 카카오 이동 시간을 받지 않는다. 문서에 있는 사람의 값만 쓴다.
// 사람이 적은 구간 시간(결정 0104)은 문서의 값이라 쓴다.
import type { Trip } from "../api/endpoints";
import type { Lodging } from "../collab/lodging";
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import type { LatLng } from "../geo/latLng";
import { pinMapLink } from "../pinPage/pageFacts";
import { isOverseas } from "../trip/countries";
import { formatDate, formatDateRange, tripDays } from "../trip/days";
import { buildSchedule } from "../trip/schedule";
import type { ManualLegTime, ResolvedLegTime } from "../trip/travelTime";
import { slotTitle } from "../tripMap/decisions";
import { isOpenSlot } from "../tripMap/pinViews";
import { resolveLegTime } from "../tripMap/legTimeViews";
import { dayPlan, planSegments, type PlanLeg } from "../tripMap/routeViews";
import {
  scheduleInput,
  scheduleTexts,
  type StopClock,
} from "../tripMap/scheduleViews";

export interface ExportPlace {
  id: string;
  name: string;
  /** 아직 정하지 않은 자리(결정 0062) */
  open: boolean;
  memo: string | null;
  /** 카카오맵 주소. 장소 id나 사람이 찍은 좌표로 만든다. 해외 여행의 직접 핀은 구글 지도 주소다(결정 0088) */
  link: string | null;
  /** 캘린더의 장소 칸. 카카오 핀은 사람이 찾은 말 그대로다. 지역이 붙어 있어 지도에서 찾기 좋다 */
  where: string | null;
  /** 사람이 찍은 좌표. 카카오 핀이면 null이다 */
  position: LatLng | null;
}

export interface ExportStop extends ExportPlace {
  /** 사람이 적은 방문 시각. "08:30", "다음 날 00:40" */
  visit: string | null;
  /** 그 Day의 자정부터 센 방문 시각(분). 자정을 넘긴 일정이면 1440보다 크다 */
  visitAt: number | null;
  /** 계산한 도착 시각. "09:00 도착", "빨라도 10:00 도착" */
  arrive: string | null;
  /** 머무는 시간(분) */
  stay: number | null;
}

export interface ExportDay {
  number: number;
  date: string;
  /** "Day 1 · 3월 14일(토)" */
  heading: string;
  /** 전날 밤 숙소에서 나서는 시각. "09:00 출발" */
  leave: string | null;
  stops: ExportStop[];
  /** 그날 밤의 숙소. 마지막 날처럼 묵지 않는 날은 null이다 */
  night: { place: ExportPlace | null; arrive: string | null } | null;
  /** 시각에 "빨라도"가 하나라도 있다 */
  atLeast: boolean;
}

export interface Itinerary {
  title: string;
  /** "3월 14일(토) – 16일(월) · 부산" */
  summary: string;
  days: ExportDay[];
  /** 확정했지만 Day가 없어 넣지 못한 장소 수 */
  unscheduled: number;
}

export interface ItineraryInput {
  trip: Trip;
  pins: readonly Pin[];
  route: Route;
  lodging: Lodging;
  /** Day 번호 → 시작 시각(분) */
  dayStarts: ReadonlyMap<number, number>;
  /** 사람이 적은 구간 시간(결정 0104). 없으면 모든 구간이 모르는 시간이다 */
  legTimes?: ReadonlyMap<string, ManualLegTime>;
}

/** 카카오 핀의 위치는 카카오가 준 값이라 쓰지 않는다. 구간은 두 핀 id로만 찾는다 */
const NO_PLACES = new Map<string, never>();

const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/**
 * 검색어에서 앞에 붙은 여행 지역을 뗀다(결정 0040). "부산 해운대 파도호텔" → "해운대 파도호텔".
 * 한 낱말만 남으면 떼지 않는다. "부산 타워"가 "타워"가 되면 알아볼 수 없다. "부산역"도 그대로다.
 */
export function withoutRegion(query: string, region: string): string {
  const text = oneLine(query);
  const prefix = `${oneLine(region)} `;
  const rest = text.slice(prefix.length);
  return prefix !== " " && text.startsWith(prefix) && rest.includes(" ")
    ? rest
    : text;
}

/** 내보낼 이름. 사람이 쓴 이름, 사람이 찾은 말 순서다. 화면과 달리 카카오가 준 이름은 쓰지 않는다 */
function placeName(pin: Pin, region: string): string {
  if (isOpenSlot(pin)) {
    return oneLine(slotTitle(pin));
  }
  if (pin.name) {
    return oneLine(pin.name);
  }
  return pin.kind === "kakao"
    ? withoutRegion(pin.kakao.query, region)
    : "이름 없는 장소";
}

function toPlace(pin: Pin, region: string, overseas: boolean): ExportPlace {
  const name = placeName(pin, region);
  const position = pin.kind === "dropped" ? pin.position : null;
  return {
    id: pin.id,
    name,
    open: isOpenSlot(pin),
    memo: pin.memo ? oneLine(pin.memo) : null,
    link: pinMapLink(pin, null, name, overseas)?.href ?? null,
    where:
      pin.kind === "kakao" ? oneLine(pin.kakao.query) : position ? name : null,
    position,
  };
}

const visitText = (clock: StopClock) =>
  [clock.tag, clock.time].filter(Boolean).join(" ");

export function buildItinerary({
  trip,
  pins,
  route,
  lodging,
  dayStarts,
  legTimes = new Map(),
}: ItineraryInput): Itinerary {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const overseas = isOverseas(trip);
  const placeOf = (id: string | null): ExportPlace | null => {
    const pin = id === null ? undefined : byId.get(id);
    return pin ? toPlace(pin, trip.region, overseas) : null;
  };

  const days = tripDays(trip.startDate, trip.endDate).map(
    ({ number, date }): ExportDay => {
      const all = dayPlan(route, lodging, number);
      // 동선과 핀은 따로 읽는다. 막 지워진 핀이 끼어도 차례가 어긋나지 않게 먼저 뺀다.
      const plan = { ...all, stops: all.stops.filter((id) => byId.has(id)) };
      const input = scheduleInput(
        plan,
        pins,
        planSegments(plan, pins, NO_PLACES),
        dayStarts.get(number) ?? null,
      );
      // 카카오 이동 시간은 화면이 알아도 쓰지 않는다. 사람이 적지 않은 구간 뒤의 시각에는 "빨라도"가 붙는다.
      const timeOf = (leg: PlanLeg): ResolvedLegTime =>
        resolveLegTime(legTimes, null, leg);
      const { stops: times } = buildSchedule(input, timeOf);
      const texts = scheduleTexts(input, timeOf);
      const stops = plan.stops.map((id, index): ExportStop => {
        const clock = texts.clocks[index] ?? null;
        return {
          ...toPlace(byId.get(id)!, trip.region, overseas),
          visit: clock?.fixed ? visitText(clock) : null,
          visitAt: times[index]?.fixed ?? null,
          arrive: clock && !clock.fixed ? clock.full : null,
          stay: times[index]?.stay ?? null,
        };
      });
      const night = {
        place: placeOf(plan.end),
        arrive: texts.lodgingClock?.full ?? null,
      };
      return {
        number,
        date,
        heading: `Day ${number} · ${formatDate(date)}`,
        leave: texts.leaveClock?.full ?? null,
        stops,
        night: number <= lodging.nightCount ? night : null,
        atLeast: [...stops, night].some((s) => s.arrive?.startsWith("빨라도")),
      };
    },
  );
  return {
    title: oneLine(trip.title),
    summary: [
      formatDateRange(trip.startDate, trip.endDate),
      oneLine(trip.region),
    ]
      .filter(Boolean)
      .join(" · "),
    days,
    unscheduled: route.unscheduled.length,
  };
}
