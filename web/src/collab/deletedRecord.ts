import * as Y from "yjs";
import {
  commentKeyPrefix,
  slotPickPrefix,
  voteKeyPrefix,
  type TripMaps,
} from "./tripDoc";

// 지운 핀의 기록(결정 0078). 핀을 지우는 트랜잭션 안에서 `deletedPins`에 한 값으로 쓴다.
// pins.ts가 이 파일을 부른다. 읽기와 되살리기는 deletedPins.ts에 있다.

/** 지운 지 이만큼 지난 기록은 읽지 않고, 다음에 누가 핀을 지울 때 버린다 */
export const DELETED_KEEP_MS = 30 * 86_400_000;

/** 기록은 이만큼까지 둔다. 넘으면 오래된 것부터 버린다 */
export const DELETED_MAX = 200;

/**
 * `deletedPins`의 값 하나. 지우는 트랜잭션이 지운 것을 키와 값 그대로 담는다.
 * 핀 필드에는 카카오에서 받은 값이 없다(결정 0007). 그래서 여기에도 없다.
 */
export interface DeletedRecord {
  /** 지운 참여자 id */
  by: string;
  /** 지운 시각(밀리초) */
  at: number;
  /** 핀 Y.Map의 필드. Yjs 타입인 값은 담지 않는다 */
  pin: Record<string, unknown>;
  /** `stops`의 값. 없으면 동선에 없었다 */
  stop?: unknown;
  /** `votes`의 키 → 값 */
  votes?: Record<string, unknown>;
  /** `comments`의 키 → 값 */
  comments?: Record<string, unknown>;
  /** `lodging`의 밤 → 값 */
  lodging?: Record<string, unknown>;
  /** `slotPicks`의 키 → 값 */
  slotPicks?: Record<string, unknown>;
  /** 이 장소로 정해 두었던 자리 핀 id → 그 자리의 `choice` 값 */
  choices?: Record<string, unknown>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 모양이 맞는 기록만 돌려준다. 하나라도 틀리면 null이다. 되살릴 수 없는 값을 되살리지 않는다 */
export function readRecord(value: unknown): DeletedRecord | null {
  if (!isRecord(value)) {
    return null;
  }
  const { by, at, pin } = value;
  if (
    typeof by !== "string" ||
    by === "" ||
    typeof at !== "number" ||
    !Number.isFinite(at) ||
    !isRecord(pin)
  ) {
    return null;
  }
  for (const part of [
    "votes",
    "comments",
    "lodging",
    "slotPicks",
    "choices",
  ] as const) {
    if (value[part] !== undefined && !isRecord(value[part])) {
      return null;
    }
  }
  return value as unknown as DeletedRecord;
}

function pick(
  map: Y.Map<unknown>,
  match: (key: string, value: unknown) => boolean,
): Record<string, unknown> | undefined {
  const found: Record<string, unknown> = {};
  let any = false;
  map.forEach((value, key) => {
    if (match(key, value)) {
      found[key] = value;
      any = true;
    }
  });
  return any ? found : undefined;
}

/**
 * 지우기 직전의 핀과 그 핀을 가리키는 값을 모은다. 지우는 함수가 지우는 것과 같은 것을 고른다.
 * 핀 페이지는 담지 않는다. 같은 핀 id로 되살리면 페이지 문서가 그대로 이어진다(결정 0029).
 */
export function snapshotPin(
  maps: TripMaps,
  pinId: string,
  pinMap: Y.Map<unknown>,
  by: string,
  at: number,
): DeletedRecord {
  const pin: Record<string, unknown> = {};
  pinMap.forEach((value, key) => {
    if (!(value instanceof Y.AbstractType)) {
      pin[key] = value;
    }
  });
  const record: DeletedRecord = { by, at, pin };
  if (maps.stops.has(pinId)) {
    record.stop = maps.stops.get(pinId);
  }
  const parts = {
    votes: pick(maps.votes, (key) => key.startsWith(voteKeyPrefix(pinId))),
    comments: pick(maps.comments, (key) =>
      key.startsWith(commentKeyPrefix(pinId)),
    ),
    lodging: pick(
      maps.lodging,
      (_, value) => isRecord(value) && value.pinId === pinId,
    ),
    slotPicks: pick(
      maps.slotPicks,
      (key) =>
        key.startsWith(slotPickPrefix(pinId)) || key.endsWith(`:${pinId}`),
    ),
    choices: undefined as Record<string, unknown> | undefined,
  };
  maps.pins.forEach((value, slotId) => {
    if (value instanceof Y.Map) {
      const choice: unknown = value.get("choice");
      if (isRecord(choice) && choice.pinId === pinId) {
        parts.choices ??= {};
        parts.choices[slotId] = choice;
      }
    }
  });
  for (const [name, part] of Object.entries(parts)) {
    if (part !== undefined) {
      record[name as keyof typeof parts] = part;
    }
  }
  return record;
}

/**
 * 버릴 기록의 키. 지우는 트랜잭션 안에서 부른다. 사람이 핀을 지울 때만 치운다(원칙 7).
 * 모양이 틀린 것, 30일 지난 것, 그 핀이 지금 살아 있는 것을 버리고, 남은 것이 200개를 넘으면 오래된 것부터 버린다.
 * 남이 같은 때 같은 기록을 버려도 둘 다 지우기라 부딪치지 않는다.
 */
export function staleRecords(maps: TripMaps, now: number): string[] {
  const stale: string[] = [];
  const kept: { key: string; at: number }[] = [];
  maps.deletedPins.forEach((value, key) => {
    const record = readRecord(value);
    if (
      record === null ||
      record.at < now - DELETED_KEEP_MS ||
      maps.pins.get(key) instanceof Y.Map
    ) {
      stale.push(key);
    } else {
      kept.push({ key, at: record.at });
    }
  });
  kept.sort(newestFirst);
  return stale.concat(kept.slice(DELETED_MAX).map(({ key }) => key));
}

/** 최근 것부터. 시각이 같으면 키 순서다 */
export function newestFirst(
  a: { key: string; at: number },
  b: { key: string; at: number },
): number {
  if (a.at !== b.at) {
    return a.at > b.at ? -1 : 1;
  }
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}
