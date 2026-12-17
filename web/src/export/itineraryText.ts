// 내보낼 일정을 사람이 읽는 글로 만든다(결정 0065). 단톡방에 붙이는 글, 인쇄, 캘린더 설명이 같이 쓴다.
import { formatMinutes } from "../trip/schedule";
import type {
  ExportDay,
  ExportPlace,
  ExportStop,
  Itinerary,
} from "./itinerary";

export const AT_LEAST_NOTE =
  "‘빨라도’는 모르는 이동 시간과 머무는 시간을 빼고 센 시각이에요. 실제로는 더 늦어질 수 있어요.";
export const EMPTY_DAY_TEXT = "아직 정한 장소가 없어요.";
export const NO_LODGING_TEXT = "아직 정하지 않았어요";

const OPEN_SLOT = "정할 자리";

/** 장소 이름. 아직 정하지 않았으면 "정할 자리: 저녁 밥집"이다 */
export function placeTitle({ name, open }: ExportPlace): string {
  return open && name !== OPEN_SLOT ? `${OPEN_SLOT}: ${name}` : name;
}

/** 이름 옆에 적을 것. "빨라도 10:00 도착, 1시간 머물기". 없으면 null이다 */
export function stopDetail({ arrive, stay }: ExportStop): string | null {
  return (
    [arrive, stay ? `${formatMinutes(stay)} 머물기` : null]
      .filter(Boolean)
      .join(", ") || null
  );
}

const indented = (place: ExportPlace) =>
  [place.memo && `메모: ${place.memo}`, place.link]
    .filter((line) => line !== null && line !== "")
    .map((line) => `   ${line}`);

const inBrackets = (text: string | null) => (text ? ` (${text})` : "");

/** 한 Day의 줄들. 제목은 넣지 않는다 */
export function dayLines({ leave, stops, night }: ExportDay): string[] {
  const lines: string[] = [];
  if (leave !== null) {
    lines.push(`숙소에서 ${leave}`);
  }
  stops.forEach((stop, index) => {
    const title = [stop.visit, placeTitle(stop)].filter(Boolean).join(" ");
    lines.push(
      `${index + 1}. ${title}${inBrackets(stopDetail(stop))}`,
      ...indented(stop),
    );
  });
  if (stops.length === 0) {
    lines.push(EMPTY_DAY_TEXT);
  }
  if (night?.place) {
    lines.push(
      `묵는 숙소: ${night.place.name}${inBrackets(night.arrive)}`,
      ...indented(night.place),
    );
  } else if (night) {
    lines.push(`묵는 숙소: ${NO_LODGING_TEXT}`);
  }
  return lines;
}

export function itineraryText({ title, summary, days }: Itinerary): string {
  return [
    [title, summary],
    ...days.map((day) => [`[${day.heading}]`, ...dayLines(day)]),
    ...(days.some((day) => day.atLeast) ? [[AT_LEAST_NOTE]] : []),
  ]
    .map((lines) => lines.join("\n"))
    .join("\n\n");
}
