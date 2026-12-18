import type { Participant, Trip } from "../api/endpoints";
import { readStoredToken, type KeyValueStorage } from "../auth/tokenStorage";

// 이 기기에 둔 여행 정보(결정 0077). 인터넷이 없을 때 여행을 열려고 둔다.
// 여행 문서는 IndexedDB에 따로 있다(y-indexeddb). 여기에는 API 서버가 주는 여행과 참여자만 둔다.
// 카카오에서 받은 값은 들어 있지 않다(결정 0007).

const PREFIX = "tripcanvas.saved.";
/** 저장 모양이 바뀌면 올린다. 다른 판의 저장본은 없는 것으로 본다 */
const VERSION = 1;

export interface SavedTrip {
  trip: Trip;
  participants: Participant[];
  /** 저장한 때. 1970년부터 센 밀리초 */
  savedAt: number;
}

export function savedTripKey(tripId: string): string {
  return PREFIX + tripId;
}

/** 서버에서 받은 여행 정보를 둔다. 저장소가 가득 차도 화면은 그대로 쓴다 */
export function saveTrip(
  storage: KeyValueStorage,
  data: { trip: Trip; participants: Participant[] },
  now: number,
): void {
  const saved = {
    v: VERSION,
    trip: data.trip,
    participants: data.participants,
    savedAt: now,
  };
  try {
    storage.setItem(savedTripKey(data.trip.id), JSON.stringify(saved));
  } catch {
    // 가득 찼거나 막힌 저장소다. 다음에 끊기면 저장본 없이 연다.
  }
}

/** 이 여행의 저장본. 없거나 모양이 틀리면 null이다 */
export function readSavedTrip(
  storage: KeyValueStorage,
  tripId: string,
): SavedTrip | null {
  const text = storage.getItem(savedTripKey(tripId));
  if (text === null) {
    return null;
  }
  try {
    return parseSaved(JSON.parse(text), tripId);
  } catch {
    return null;
  }
}

export function forgetSavedTrip(storage: KeyValueStorage, tripId: string) {
  storage.removeItem(savedTripKey(tripId));
}

/** 이 기기에 저장본이 있는 여행들 */
export function listSavedTrips(storage: KeyValueStorage): SavedTrip[] {
  const ids: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null && key.startsWith(PREFIX)) {
      ids.push(key.slice(PREFIX.length));
    }
  }
  return ids.flatMap((id) => {
    const saved = readSavedTrip(storage, id);
    return saved === null ? [] : [saved];
  });
}

/** 이 기기에 토큰도 있어 열 수 있는 여행의 저장본. 토큰이 없으면 들어갈 수 없다 */
export function listOpenableSavedTrips(storage: KeyValueStorage): SavedTrip[] {
  return listSavedTrips(storage).filter(
    ({ trip }) => readStoredToken(storage, trip.id) !== null,
  );
}

function isText(value: unknown): value is string {
  return typeof value === "string";
}

function parseSaved(value: unknown, tripId: string): SavedTrip | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { v, trip, participants, savedAt } = value as Record<string, unknown>;
  if (v !== VERSION || typeof savedAt !== "number") {
    return null;
  }
  if (!isTrip(trip) || trip.id !== tripId || !Array.isArray(participants)) {
    return null;
  }
  if (!participants.every(isParticipant)) {
    return null;
  }
  return { trip, participants, savedAt };
}

function isTrip(value: unknown): value is Trip {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const trip = value as Record<string, unknown>;
  return [trip.id, trip.title, trip.startDate, trip.endDate, trip.region].every(
    isText,
  );
}

function isParticipant(value: unknown): value is Participant {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const p = value as Record<string, unknown>;
  return (
    isText(p.id) &&
    isText(p.nickname) &&
    isText(p.color) &&
    typeof p.owner === "boolean"
  );
}
