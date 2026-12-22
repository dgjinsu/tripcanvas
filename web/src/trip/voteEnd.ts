// 투표 마감 시각의 글과 칸(결정 0097). 마감은 여행지 시간대로 적고 보여 준다(결정 0095).
// 문서에는 시간대 없는 UTC 밀리초로 둔다. 남은 시간은 이 기기의 시계로 센다.
import { addDays, formatDate, parseDate } from "./days";
import { zonedDate, zonedMinutes, zoneOffset } from "./timeZones";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** 날짜 칸과 시각 칸의 값. `2027-03-12`, `21:00` 꼴이다 */
export interface VoteEndFields {
  date: string;
  time: string;
}

const two = (n: number) => String(n).padStart(2, "0");

/** 자정부터 센 분을 `21:05`로 */
function clockText(minutes: number): string {
  return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/**
 * 여행지 벽시계의 날짜와 분을 그때(UTC 밀리초)로 바꾼다. 날짜가 틀리면 null이다.
 * 여름 시간이 끝나 같은 시각이 두 번이면 앞의 것이다.
 * 여름 시간이 시작해 없는 시각이면 건너뛴 만큼 뒤의 때다. 02:30은 03:30이 된다.
 */
export function zonedWallToMs(
  date: string,
  minutes: number,
  zone: string,
): number | null {
  const midnight = parseDate(date);
  if (midnight === null) {
    return null;
  }
  // 벽시계 값을 UTC로 읽은 때. 여기서 그 시간대의 차이를 뺀다.
  const plain = midnight + minutes * MINUTE_MS;
  const before = zoneOffset(plain - DAY_MS, zone);
  const after = zoneOffset(plain + DAY_MS, zone);
  const tries = [plain - before * MINUTE_MS, plain - after * MINUTE_MS].sort(
    (a, b) => a - b,
  );
  const fits = tries.find(
    (ms) => zonedDate(ms, zone) === date && zonedMinutes(ms, zone) === minutes,
  );
  return fits ?? plain - before * MINUTE_MS;
}

/** 칸의 값을 그때로 바꾼다. 비었거나 틀리면 null이다 */
export function parseVoteEndFields(
  fields: VoteEndFields,
  zone: string,
): number | null {
  const match = TIME_PATTERN.exec(fields.time);
  if (match === null) {
    return null;
  }
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return zonedWallToMs(fields.date, minutes, zone);
}

/** 그때를 여행지의 날짜와 시각 칸 값으로 */
export function voteEndFields(ms: number, zone: string): VoteEndFields {
  return { date: zonedDate(ms, zone), time: clockText(zonedMinutes(ms, zone)) };
}

/** 마감을 처음 정할 때 칸에 넣어 둘 값. 여행지의 내일 21:00이다 */
export function defaultVoteEndFields(now: number, zone: string): VoteEndFields {
  return { date: addDays(zonedDate(now, zone), 1), time: "21:00" };
}

/**
 * `3월 12일(금) 21:00`. 여행지 시간대로 쓴다. 지금과 해가 다르면 해를 붙인다.
 * 이 기기와 여행지의 UTC 차이가 다르면(`device`가 그 기기의 차이) `현지` 시각이라고 붙인다.
 */
export function formatVoteEnd(
  ms: number,
  zone: string,
  now: number,
  device: number,
): string {
  const date = zonedDate(ms, zone);
  const year = date.slice(0, 4);
  const text = `${year === zonedDate(now, zone).slice(0, 4) ? "" : `${year}년 `}${formatDate(date)} ${clockText(zonedMinutes(ms, zone))}`;
  return zoneOffset(ms, zone) === device ? text : `${text} (현지 시각)`;
}

/** `3시간 12분 남았어요`. 0 이하면 마감됐다고 한다 */
export function remainingText(left: number): string {
  if (left <= 0) {
    return "마감됐어요";
  }
  const minutes = Math.floor(left / MINUTE_MS);
  if (minutes < 1) {
    return "곧 마감돼요";
  }
  if (minutes < 60) {
    return `${minutes}분 남았어요`;
  }
  const hours = Math.floor(left / HOUR_MS);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest === 0
      ? `${hours}시간 남았어요`
      : `${hours}시간 ${rest}분 남았어요`;
  }
  const days = Math.floor(left / DAY_MS);
  const rest = hours % 24;
  return rest === 0 ? `${days}일 남았어요` : `${days}일 ${rest}시간 남았어요`;
}

/** 남은 시간 글이 바뀔 때까지의 밀리초. 0보다 크다. 마감이 지났으면 null이다 */
export function msUntilRemainingChanges(left: number): number | null {
  if (left <= 0) {
    return null;
  }
  // 분은 내려 센다. 남은 밀리초가 분의 경계 아래로 내려가는 때다.
  return (left % MINUTE_MS) + 1;
}
