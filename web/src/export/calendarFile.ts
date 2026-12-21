// 내보낼 일정을 캘린더 파일(.ics)로 만든다(결정 0065, RFC 5545). React 없이 글만 만든다.
import type { LatLng } from "../geo/latLng";
import { addDays, parseDate } from "../trip/days";
import {
  offsetText,
  zoneChanges,
  zoneOffset,
  type ZoneChange,
} from "../trip/timeZones";
import type {
  ExportDay,
  ExportPlace,
  ExportStop,
  Itinerary,
} from "./itinerary";
import { AT_LEAST_NOTE, dayLines, placeTitle } from "./itineraryText";

const DAY_MINUTES = 24 * 60;
const DAY_MS = 86_400_000;
/** 한 줄의 바이트 수. 줄 끝의 CRLF는 세지 않는다 */
const LINE_BYTES = 75;

export interface CalendarEvent {
  /** 다시 내려받아도 같은 이름. 캘린더가 이것으로 같은 일정을 알아보고 덮어쓴다 */
  uid: string;
  /** 종일 일정은 "20270314", 시각 있는 일정은 "20270314T083000"이다 */
  start: string;
  /** 끝. 종일 일정은 다음 날이다. 머무는 시간을 모르면 null이다 */
  end: string | null;
  allDay: boolean;
  summary: string;
  description: string;
  location: string | null;
  position: LatLng | null;
  url: string | null;
  /** 아직 정하지 않은 자리 */
  tentative: boolean;
}

const dateText = (date: string) => date.replaceAll("-", "");

/** `date`의 자정부터 센 분을 그 지역 시각으로 쓴다. 하루를 넘으면 다음 날이 된다 */
function momentOf(date: string, minutes: number): string {
  const day = addDays(date, Math.floor(minutes / DAY_MINUTES));
  const rest = minutes % DAY_MINUTES;
  const clock = [Math.floor(rest / 60), rest % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join("");
  return `${dateText(day)}T${clock}00`;
}

const joined = (lines: (string | null | false)[]) =>
  lines.filter(Boolean).join("\n");

function allDay(
  date: string,
  fields: Pick<CalendarEvent, "uid" | "summary" | "description"> &
    Partial<CalendarEvent>,
): CalendarEvent {
  return {
    start: dateText(date),
    end: dateText(addDays(date, 1)),
    allDay: true,
    location: null,
    position: null,
    url: null,
    tentative: false,
    ...fields,
  };
}

/**
 * 일정들. 자리마다 UID가 정해져 있어 다시 넣으면 덮어쓴다.
 *
 * - 방문 시각이 있는 장소: 핀마다 시각 있는 일정. 머무는 시간을 모르면 끝을 적지 않는다.
 * - 갈 곳이 있는 Day: 하루에 종일 일정 하나. 시각이 없는 장소는 여기 설명에 순서대로 있다.
 * - 정한 숙소: 밤마다 종일 일정 하나. 여러 밤을 묶지 않아 나중에 한 밤만 바뀌어도 그 밤이 바뀐다.
 */
export function calendarEvents(
  { title, days }: Itinerary,
  tripId: string,
): CalendarEvent[] {
  const uid = (kind: string, id: string | number) =>
    `${kind}-${id}@${tripId}.tripcanvas`;

  const stopEvent = (
    day: ExportDay,
    stop: ExportStop,
    visitAt: number,
  ): CalendarEvent => ({
    uid: uid("place", stop.id),
    start: momentOf(day.date, visitAt),
    end: stop.stay ? momentOf(day.date, visitAt + stop.stay) : null,
    allDay: false,
    summary: placeTitle(stop),
    description: joined([
      stop.memo,
      stop.stay === null && "머무는 시간은 아직 적지 않았어요.",
      stop.link,
      `${title} · Day ${day.number}`,
    ]),
    location: stop.where,
    position: stop.position,
    url: stop.link,
    tentative: stop.open,
  });

  const nightEvent = (day: ExportDay, place: ExportPlace): CalendarEvent =>
    allDay(day.date, {
      uid: uid("night", day.number),
      summary: `숙소: ${place.name}`,
      description: joined([
        place.memo,
        place.link,
        `${title} · ${day.number}박째`,
      ]),
      location: place.where,
      position: place.position,
      url: place.link,
    });

  return days.flatMap((day) => [
    ...(day.stops.length > 0
      ? [
          allDay(day.date, {
            uid: uid("day", day.number),
            summary: `${title} Day ${day.number}`,
            description: joined([
              ...dayLines(day),
              day.atLeast && AT_LEAST_NOTE,
            ]),
          }),
        ]
      : []),
    ...day.stops.flatMap((stop) =>
      stop.visitAt === null ? [] : [stopEvent(day, stop, stop.visitAt)],
    ),
    ...(day.night?.place ? [nightEvent(day, day.night.place)] : []),
  ]);
}

/** 글 값의 이스케이프. 줄바꿈은 `\n`으로 쓰고 다른 제어 문자는 뺀다 */
export function escapeText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, "\n")
      // eslint-disable-next-line no-control-regex -- 파일을 깨는 제어 문자를 빼는 자리다
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
      .replace(/[\\;,]/g, "\\$&")
      .replaceAll("\n", "\\n")
  );
}

const encoder = new TextEncoder();

/** 75바이트마다 줄을 접는다. 글자 가운데에서 자르지 않는다. 이어진 줄은 빈칸 하나로 시작한다 */
export function foldLine(line: string): string {
  let folded = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > LINE_BYTES) {
      folded += "\r\n ";
      bytes = 1;
    }
    folded += char;
    bytes += size;
  }
  return folded;
}

function eventLines(
  event: CalendarEvent,
  stamp: string,
  sequence: number,
  timeZone: string,
): string[] {
  const zone = event.allDay ? ";VALUE=DATE" : `;TZID=${timeZone}`;
  return [
    "BEGIN:VEVENT",
    `UID:${escapeText(event.uid)}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${sequence}`,
    `DTSTART${zone}:${event.start}`,
    ...(event.end === null ? [] : [`DTEND${zone}:${event.end}`]),
    `SUMMARY:${escapeText(event.summary)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    ...(event.location === null
      ? []
      : [`LOCATION:${escapeText(event.location)}`]),
    ...(event.position === null
      ? []
      : [`GEO:${event.position.lat};${event.position.lng}`]),
    ...(event.url === null ? [] : [`URL:${event.url}`]),
    `STATUS:${event.tentative ? "TENTATIVE" : "CONFIRMED"}`,
    // 종일 일정이 그날을 "바쁨"으로 막지 않게 한다.
    ...(event.allDay ? ["TRANSP:TRANSPARENT"] : []),
    "END:VEVENT",
  ];
}

/** `20270314` 꼴 날짜를 그날 UTC 자정의 밀리초로 */
function dayMs(moment: string): number | null {
  const date = moment.slice(0, 8);
  return parseDate(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`,
  );
}

/** 바뀐 때를 그 전 시계의 벽시계로. VTIMEZONE의 DTSTART는 이렇게 쓴다 */
function localStamp(at: number, offset: number): string {
  return new Date(at + offset * 60_000)
    .toISOString()
    .replace(/[-:]|\.\d{3}Z$/g, "");
}

/**
 * 여행지 시간대의 정의(결정 0095). 시각 있는 일정의 앞뒤 이틀 사이에 시계가 바뀐 때를 모두 적는다.
 * 1970년부터 첫 일정 앞의 시계를 쓰고, 여름 시간이 시작하고 끝나는 때를 하나씩 더한다. 되풀이 규칙(RRULE)은 쓰지 않는다.
 * 여름 시간인지는 그해 1월과 7월 가운데 시계가 늦은 쪽을 표준으로 보고 가른다.
 */
function timeZoneLines(
  timeZone: string,
  events: readonly CalendarEvent[],
  now: number,
): string[] {
  const days = events
    .filter((event) => !event.allDay)
    .flatMap((event) => [event.start, event.end ?? event.start])
    .map(dayMs)
    .filter((ms) => ms !== null);
  const from = (days.length > 0 ? Math.min(...days) : now) - 2 * DAY_MS;
  const to = (days.length > 0 ? Math.max(...days) : now) + 2 * DAY_MS;
  const year = new Date(from).getUTCFullYear();
  const standard = Math.min(
    zoneOffset(Date.UTC(year, 0, 15), timeZone),
    zoneOffset(Date.UTC(year, 6, 15), timeZone),
  );
  const first = zoneOffset(from, timeZone);
  const observance = (start: string, change: ZoneChange) => {
    const kind = change.to > standard ? "DAYLIGHT" : "STANDARD";
    return [
      `BEGIN:${kind}`,
      `DTSTART:${start}`,
      `TZOFFSETFROM:${offsetText(change.from)}`,
      `TZOFFSETTO:${offsetText(change.to)}`,
      `END:${kind}`,
    ];
  };
  return [
    "BEGIN:VTIMEZONE",
    `TZID:${timeZone}`,
    ...observance("19700101T000000", { at: 0, from: first, to: first }),
    ...zoneChanges(timeZone, from, to).flatMap((change) =>
      observance(localStamp(change.at, change.from), change),
    ),
    "END:VTIMEZONE",
  ];
}

/**
 * 캘린더 파일의 글. `now`는 내려받는 때(밀리초)다.
 * 시각 있는 일정은 여행지 시간대(`timeZone`)의 벽시계로 적는다(결정 0095). 국내는 `Asia/Seoul`이다.
 */
export function calendarFile(
  title: string,
  events: readonly CalendarEvent[],
  now: number,
  timeZone: string,
): string {
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, "");
  // 나중에 받은 파일이 늘 더 새것이어야 캘린더가 덮어쓴다. 문서에 번호를 두지 않고 시각(분)으로 센다.
  const sequence = Math.floor(now / 60_000);
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//tripcanvas//trip export//KO",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeText(title)}`,
    ...timeZoneLines(timeZone, events, now),
    ...events.flatMap((event) => eventLines(event, stamp, sequence, timeZone)),
    "END:VCALENDAR",
  ]
    .map((line) => `${foldLine(line)}\r\n`)
    .join("");
}

/** 내려받는 파일 이름. 파일 이름에 쓸 수 없는 글자는 빈칸으로 바꾼다 */
export function calendarFileName(title: string): string {
  const name = title
    // eslint-disable-next-line no-control-regex -- 파일 이름에 쓸 수 없는 글자다
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "");
  return `${name || "여행 일정"}.ics`;
}
