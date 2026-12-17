// 오늘 모드의 계산(결정 0049). React와 지도 없이 계산만 한다.
// 오늘은 이 기기의 시간대가 아니라 한국 시각의 날짜다. 여행지가 국내라서다.
import type { Pin } from "../collab/pins";
import {
  buildSchedule,
  formatClock,
  formatMinutes,
  lateText,
  momentText,
  type Moment,
  type ScheduleInput,
} from "../trip/schedule";
import type { LegTime, TravelLeg } from "../trip/travelTime";
import { tripTiming } from "../trip/tripList";

const DAY_MS = 86_400_000;
/** 한국 시각은 UTC보다 9시간 빠르다. 서머타임이 없다 */
const SEOUL_OFFSET_MS = 9 * 3_600_000;

/** 휴대폰 시트가 보여 주는 것. `오늘`이나 `전체 일정`이다 */
export type SheetMode = "today" | "all";

/** 그 시각의 한국 날짜를 `2027-01-10` 꼴로 */
export function seoulDate(nowMs: number): string {
  return new Date(nowMs + SEOUL_OFFSET_MS).toISOString().slice(0, 10);
}

/** 한국 시각으로 다음 자정까지 남은 밀리초. 0보다 크다 */
export function msUntilNextSeoulDay(nowMs: number): number {
  const sinceMidnight = (nowMs + SEOUL_OFFSET_MS) % DAY_MS;
  return DAY_MS - sinceMidnight;
}

/** 오늘이 여행의 며칠째인지(1부터). 여행 기간 밖이면 null이다 */
export function todayDayNumber(
  startDate: string,
  endDate: string,
  today: string,
): number | null {
  const timing = tripTiming(startDate, endDate, today);
  return timing.kind === "ongoing" ? timing.dayNumber : null;
}

/** 동선에서 아직 다녀왔다고 표시하지 않은 첫 장소. 모두 다녀왔거나 비었으면 null이다 */
export function nextStopId(
  stops: readonly string[],
  visited: ReadonlySet<string>,
): string | null {
  return stops.find((id) => !visited.has(id)) ?? null;
}

/**
 * 카카오맵 길찾기 주소. 앱이 있으면 앱으로 열린다.
 * 카카오 핀은 장소 id만 쓴다. 위치를 못 찾았어도 열린다.
 * 직접 핀은 사람이 찍은 좌표를 쓴다. 좌표가 없으면 null이다.
 */
export function kakaoRouteLink(pin: Pin): string | null {
  if (pin.kind === "kakao") {
    return `https://map.kakao.com/link/to/${encodeURIComponent(pin.kakao.placeId)}`;
  }
  if (!pin.position) {
    return null;
  }
  // 주소가 이름과 좌표를 쉼표로 나눈다. 이름의 쉼표는 띄어쓰기로 바꾼다.
  const name = encodeURIComponent(
    (pin.name ?? "이름 없는 장소").replaceAll(",", " "),
  );
  return `https://map.kakao.com/link/to/${name},${String(pin.position.lat)},${String(pin.position.lng)}`;
}

/**
 * 네이버 지도 검색 주소. 사람이 쓴 이름이나 검색어만 넘긴다.
 * 카카오에서 받은 이름과 좌표는 넘기지 않는다(결정 0007). 그래서 화면 이름(pinLabel)을 쓰지 않는다.
 * 넘길 글이 없으면 null이다.
 */
export function naverSearchLink(pin: Pin): string | null {
  // 정하지 않은 자리의 이름은 장소 이름이 아니다(결정 0062).
  if (pin.slot?.choice === null) {
    return null;
  }
  const text = pin.name ?? (pin.kind === "kakao" ? pin.kakao.query : undefined);
  return text
    ? `https://map.naver.com/p/search/${encodeURIComponent(text)}`
    : null;
}

/** 시각 칸 하나. 줄의 맨 앞에 숫자를 세로로 맞춰 적는다 */
export interface TimeCell {
  /** `08:30` 꼴. 다음 날 시각이어도 숫자만이다 */
  clock: string;
  /** 숫자 아래의 작은 글. 사람이 적은 방문 시각이면 없다. "빨라도"를 빼지 않는다(결정 0058) */
  note: string | null;
  /** 사람이 적은 방문 시각인지. 굵게 그린다 */
  fixed: boolean;
  /** 낭독기가 읽을 글. "방문 시각 18:00", "빨라도 10:00 도착" */
  text: string;
}

export interface TodayStopTime {
  time: TimeCell | null;
  /** 머무는 시간과 나서는 시각 */
  stay: string | null;
  /** 방문 시각에 못 맞추는 까닭 */
  late: string | null;
}

export interface TodayTimes {
  stops: TodayStopTime[];
  /** 전날 밤 숙소에서 나서는 시각 */
  leave: TimeCell | null;
  /** 그날 밤 숙소에 도착하는 시각 */
  lodging: TimeCell | null;
}

function timeCell(
  { at, atLeast }: Moment,
  kind: "방문 시각" | "도착" | "출발",
): TimeCell {
  const full = formatClock(at);
  const clock = full.slice(-5);
  const fixed = kind === "방문 시각";
  const text = fixed
    ? `방문 시각 ${full}`
    : `${momentText({ at, atLeast })} ${kind}`;
  const later = full.slice(0, -5).trim();
  return {
    clock,
    note:
      [later, fixed ? "" : atLeast ? "빨라도" : kind]
        .filter(Boolean)
        .join(" ") || null,
    fixed,
    text,
  };
}

/** 오늘 동선의 줄마다 적을 시각. 하루 시간표(결정 0058, 0061)의 값을 칸에 맞게 나눈다 */
export function todayTimes(
  input: ScheduleInput,
  timeOf: (leg: TravelLeg) => LegTime,
): TodayTimes {
  const { start, fromLodging, toLodging } = input;
  const { stops, lodging } = buildSchedule(input, timeOf);
  // 갈 곳이 없는 날에는 적을 시각이 없다. 숙소에서 숙소로 옮기는 날은 있다.
  const moving = stops.length > 0 || (fromLodging && toLodging);
  return {
    stops: stops.map(({ fixed, arrive, stay, depart, late }) => ({
      time:
        fixed !== null
          ? timeCell({ at: fixed, atLeast: false }, "방문 시각")
          : arrive && timeCell(arrive, "도착"),
      stay:
        stay === null
          ? null
          : depart === null
            ? `${formatMinutes(stay)} 머물러요`
            : // 계산한 도착이면 시각 칸에 "빨라도"가 있다. 한 줄에 두 번 적지 않는다.
              `${formatMinutes(stay)} · ${fixed === null ? formatClock(depart.at) : momentText(depart)} 출발`,
      late: late && lateText(late),
    })),
    leave:
      start !== null && fromLodging && moving
        ? timeCell({ at: start, atLeast: false }, "출발")
        : null,
    lodging: lodging && moving ? timeCell(lodging, "도착") : null,
  };
}
