import type * as Y from "yjs";
import {
  MANUAL_MODES,
  type ManualLegTime,
  type ManualMode,
} from "../trip/travelTime";
import { isStayMinutes, pinMapOf, STAY_MAX } from "./pins";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 사람이 적은 구간 이동 시간(결정 0104).
//
// - 키는 `{앞 핀 id}>{뒤 핀 id}`다. 동선에서 이웃한 두 장소(숙소 포함)를 가리킨다. 방향이 있다.
// - 값은 `{ minutes, mode }` 한 값이다. 수단에 따라 시간이 달라서 함께 바꾼다. 수단을 고르지 않았으면 `mode`가 없다.
// - 순서가 바뀌어 이웃이 아니게 된 구간의 값은 지우지 않는다. 읽는 쪽이 지금 동선의 이웃한 두 장소로만 찾는다.
//   다시 이웃하면 돌아온다. 핀을 지울 때도 지우지 않는다. 되살리면 돌아온다.
// - 카카오 길찾기의 답(결정 0050)은 여기에 쓰지 않는다. 사람이 적은 값만 쓴다(결정 0007).

/** 적을 수 있는 가장 긴 시간(분). 머무는 시간과 같은 하루다 */
export const LEG_MINUTES_MAX = STAY_MAX;

const SEPARATOR = ">";

/** 구간 키. 앞 장소에서 뒤 장소로 가는 구간이다 */
export function legTimeKey(from: string, to: string): string {
  return `${from}${SEPARATOR}${to}`;
}

/** 키를 두 핀 id로 나눈다. 꼴이 틀리면 null이다 */
export function parseLegTimeKey(
  key: string,
): { from: string; to: string } | null {
  const parts = key.split(SEPARATOR);
  if (parts.length !== 2) {
    return null;
  }
  const [from, to] = parts as [string, string];
  return from !== "" && to !== "" && from !== to ? { from, to } : null;
}

function isManualMode(value: unknown): value is ManualMode {
  return (MANUAL_MODES as readonly unknown[]).includes(value);
}

/** 문서의 값을 읽는다. 시간이 틀리면 null이다. 모르는 수단은 수단 없이 읽는다 */
function readValue(value: unknown): ManualLegTime | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const { minutes, mode } = value as Record<string, unknown>;
  if (!isStayMinutes(minutes)) {
    return null;
  }
  return { minutes, mode: isManualMode(mode) ? mode : null };
}

/** 문서의 값이 쓰려는 값과 똑같은지. 모르는 수단이 든 값은 수단 없이 쓰려는 값과 다르다 */
function sameValue(value: unknown, time: ManualLegTime): boolean {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { minutes, mode } = value as Record<string, unknown>;
  return minutes === time.minutes && (mode ?? null) === time.mode;
}

/**
 * 구간 키 → 사람이 적은 시간. 꼴이 틀린 키와 값은 없는 것으로 본다. 지우지 않는다.
 * 핀이 살아 있는지는 보지 않는다. 화면은 지금 동선에서 이웃한 두 핀의 키로만 찾는다.
 */
export function readLegTimes(doc: Y.Doc): Map<string, ManualLegTime> {
  const times = new Map<string, ManualLegTime>();
  tripMaps(doc).legTimes.forEach((value, key) => {
    const read = parseLegTimeKey(key) && readValue(value);
    if (read) {
      times.set(key, read);
    }
  });
  return times;
}

/**
 * 구간 시간을 쓴다. null이면 키를 지운다. 두 핀 가운데 하나라도 없으면 false다. 값이 같으면 쓰지 않는다.
 * 지금 동선에서 이웃한지는 보지 않는다. 쓰는 사이 남이 순서를 바꿔도 값은 그 두 장소에 남는다.
 */
export function setLegTime(
  doc: Y.Doc,
  from: string,
  to: string,
  time: ManualLegTime | null,
  origin: WriteOrigin,
): boolean {
  const key = legTimeKey(from, to);
  if (parseLegTimeKey(key) === null) {
    throw new RangeError("from, to: 서로 다른 핀 id여야 한다");
  }
  if (time !== null) {
    if (!isStayMinutes(time.minutes)) {
      throw new RangeError(`minutes: 0~${LEG_MINUTES_MAX}의 정수여야 한다`);
    }
    if (time.mode !== null && !isManualMode(time.mode)) {
      throw new RangeError("mode: 정해 둔 수단이거나 null이어야 한다");
    }
  }
  if (pinMapOf(doc, from) === null || pinMapOf(doc, to) === null) {
    return false;
  }
  const { legTimes } = tripMaps(doc);
  if (time === null ? !legTimes.has(key) : sameValue(legTimes.get(key), time)) {
    return true;
  }
  doc.transact(() => {
    if (time === null) {
      legTimes.delete(key);
    } else {
      legTimes.set(
        key,
        time.mode === null
          ? { minutes: time.minutes }
          : { minutes: time.minutes, mode: time.mode },
      );
    }
  }, origin);
  return true;
}

/** 구간 시간이 바뀌면 부른다. 끄는 함수를 돌려준다 */
export function observeLegTimes(doc: Y.Doc, listener: () => void): () => void {
  const { legTimes } = tripMaps(doc);
  const handler = () => listener();
  legTimes.observe(handler);
  return () => legTimes.unobserve(handler);
}
