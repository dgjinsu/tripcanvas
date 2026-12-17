// 오늘 모드의 계산(결정 0049). React와 지도 없이 계산만 한다.
// 오늘은 이 기기의 시간대가 아니라 한국 시각의 날짜다. 여행지가 국내라서다.
import type { Pin } from "../collab/pins";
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
