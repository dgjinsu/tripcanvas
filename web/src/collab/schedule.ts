import type * as Y from "yjs";
import { CLOCK_MAX, isClock, isStayMinutes, pinMapOf, STAY_MAX } from "./pins";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 하루 시간표에 사람이 적는 값은 세 가지다(결정 0058, 0061).
//
// - 머무는 시간은 핀의 `stayMinutes`에, 방문 시각은 핀의 `arriveAt`에 쓴다. `stops`에 넣으면 순서를 옮기는 사람과 시간을 고치는 사람이
//   같은 값을 통째로 바꿔서 한쪽이 사라진다.
// - Day의 시작 시각은 `dayStarts`에 Day 번호를 키로 쓴다.
//
// 도착과 출발 시각은 쓰지 않는다. 화면이 trip/schedule.ts로 계산한다.

/** Day 번호 키. `"1"`, `"2"`만 받는다. `"01"`이나 `"1.0"`은 같은 Day를 가리키는 다른 키라서 받지 않는다 */
function parseDay(key: string): number | null {
  return /^[1-9]\d{0,5}$/.test(key) ? Number(key) : null;
}

/**
 * Day 번호 → 시작 시각(분). `dayCount`는 여행 기간의 Day 수다.
 * 기간 밖 Day와 틀린 값은 없는 것으로 본다. 지우지는 않는다. 기간을 다시 늘리면 돌아온다.
 */
export function readDayStarts(
  doc: Y.Doc,
  dayCount: number,
): Map<number, number> {
  const starts: [number, number][] = [];
  tripMaps(doc).dayStarts.forEach((value, key) => {
    const day = parseDay(key);
    if (day !== null && day <= dayCount && isClock(value)) {
      starts.push([day, value]);
    }
  });
  return new Map(starts.sort(([a], [b]) => a - b));
}

/** Day의 시작 시각을 바꾼다. null이면 키를 지운다. 값이 같으면 쓰지 않는다 */
export function setDayStart(
  doc: Y.Doc,
  day: number,
  minutes: number | null,
  origin: WriteOrigin,
): void {
  const key = String(day);
  if (parseDay(key) === null) {
    throw new RangeError("day: 1 이상의 정수여야 한다");
  }
  if (minutes !== null && !isClock(minutes)) {
    throw new RangeError(
      `dayStarts: 0~${CLOCK_MAX}의 정수이거나 null이어야 한다`,
    );
  }
  const { dayStarts } = tripMaps(doc);
  if (minutes === null ? !dayStarts.has(key) : dayStarts.get(key) === minutes) {
    return;
  }
  doc.transact(() => {
    if (minutes === null) {
      dayStarts.delete(key);
    } else {
      dayStarts.set(key, minutes);
    }
  }, origin);
}

/**
 * 머무는 시간(분)을 바꾼다. null이면 키를 지운다. 핀이 없으면 false다. 값이 같으면 쓰지 않는다.
 * 확정이 아니거나 숙소인 핀에도 쓸 수 있다. 확정을 되돌리는 사람과 동시에 고쳐도 값이 남게 하려고다.
 */
export function setPinStay(
  doc: Y.Doc,
  pinId: string,
  minutes: number | null,
  origin: WriteOrigin,
): boolean {
  if (minutes !== null && !isStayMinutes(minutes)) {
    throw new RangeError(
      `stayMinutes: 0~${STAY_MAX}의 정수이거나 null이어야 한다`,
    );
  }
  return setPinMinutes(doc, pinId, "stayMinutes", minutes, origin);
}

/** 방문 시각(자정부터 센 분)을 바꾼다. 나머지는 `setPinStay`와 같다 */
export function setPinArriveAt(
  doc: Y.Doc,
  pinId: string,
  at: number | null,
  origin: WriteOrigin,
): boolean {
  if (at !== null && !isClock(at)) {
    throw new RangeError(
      `arriveAt: 0~${CLOCK_MAX}의 정수이거나 null이어야 한다`,
    );
  }
  return setPinMinutes(doc, pinId, "arriveAt", at, origin);
}

function setPinMinutes(
  doc: Y.Doc,
  pinId: string,
  field: "stayMinutes" | "arriveAt",
  minutes: number | null,
  origin: WriteOrigin,
): boolean {
  const pin = pinMapOf(doc, pinId);
  if (pin === null) {
    return false;
  }
  if (minutes === null ? !pin.has(field) : pin.get(field) === minutes) {
    return true;
  }
  doc.transact(() => {
    if (minutes === null) {
      pin.delete(field);
    } else {
      pin.set(field, minutes);
    }
  }, origin);
  return true;
}

/** 시작 시각이 바뀌면 부른다. 머무는 시간과 방문 시각은 핀이라서 `observePins`가 알린다. 끄는 함수를 돌려준다 */
export function observeDayStarts(doc: Y.Doc, listener: () => void): () => void {
  const { dayStarts } = tripMaps(doc);
  const handler = () => listener();
  dayStarts.observe(handler);
  return () => dayStarts.unobserve(handler);
}
