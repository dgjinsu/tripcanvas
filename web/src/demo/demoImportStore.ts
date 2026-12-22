import type { KeyValueStorage } from "../auth/tokenStorage";
import type { DemoPlace } from "../collab/demoImport";
import { isLatLng } from "../geo/latLng";
import { dayCount } from "../trip/days";
import { decodeBytes } from "../tripCopy/bytesText";

// 이 기기에 담아 둔 견본(결정 0102)을 읽고 지운다. 첫 화면이 가져오기를 띄울지 보므로 Yjs를 가져오지 않는다(결정 0110).
// 담기와 새 여행 만들기는 `demoImport.ts`에 있다.

export const DEMO_IMPORT_KEY = "tripcanvas.demoImport";

/** 담아 둔 지 이만큼 지나면 버린다. 로그인과 동의에는 충분하다 */
export const DEMO_IMPORT_TTL_MS = 24 * 60 * 60 * 1000;

/** 담아 둔 견본. 견본 코드가 바뀌어도 옮길 수 있게 이름과 장소도 함께 담는다 */
export interface DemoSnapshot {
  savedAt: number;
  trip: { title: string; startDate: string; endDate: string; region: string };
  /** 견본 문서에서 나의 참여자 id */
  me: string;
  /** 견본 참여자 id → 이름 */
  names: Readonly<Record<string, string>>;
  /** 견본 검색의 장소 id → 이름과 위치 */
  places: Readonly<Record<string, DemoPlace>>;
  /** 견본 문서 전체(Yjs 업데이트) */
  doc: Uint8Array;
}

export interface StoredSnapshot {
  v: 1;
  savedAt: number;
  trip: DemoSnapshot["trip"];
  me: string;
  names: Record<string, string>;
  places: Record<string, { name: string; lat: number; lng: number }>;
  doc: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function parse(text: string, now: number): DemoSnapshot | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw) || raw.v !== 1 || typeof raw.savedAt !== "number") {
    return null;
  }
  // 시계가 거꾸로 간 기기도 하루 안이면 받는다.
  if (!(Math.abs(now - raw.savedAt) < DEMO_IMPORT_TTL_MS)) {
    return null;
  }
  const { trip, names, places } = raw;
  if (
    !isRecord(trip) ||
    !isText(trip.title) ||
    !isText(trip.startDate) ||
    !isText(trip.endDate) ||
    typeof trip.region !== "string" ||
    dayCount(trip.startDate, trip.endDate) < 1 ||
    !isText(raw.me) ||
    !isRecord(names) ||
    !isRecord(places) ||
    !isText(raw.doc)
  ) {
    return null;
  }
  const nameEntries = Object.entries(names);
  if (!nameEntries.every(([, name]) => isText(name))) {
    return null;
  }
  const placeEntries: [string, DemoPlace][] = [];
  for (const [id, place] of Object.entries(places)) {
    if (!isRecord(place) || !isText(place.name)) {
      return null;
    }
    const position = { lat: place.lat, lng: place.lng };
    if (!isLatLng(position)) {
      return null;
    }
    placeEntries.push([id, { name: place.name, position }]);
  }
  let doc: Uint8Array;
  try {
    doc = decodeBytes(raw.doc);
  } catch {
    return null;
  }
  return {
    savedAt: raw.savedAt,
    trip: {
      title: trip.title,
      startDate: trip.startDate,
      endDate: trip.endDate,
      region: trip.region,
    },
    me: raw.me,
    names: Object.fromEntries(nameEntries) as Record<string, string>,
    places: Object.fromEntries(placeEntries),
    doc,
  };
}

/** 담아 둔 견본. 없거나, 틀렸거나, 하루가 지났으면 null이고 틀린 값은 지운다 */
export function readDemoImport(
  storage: KeyValueStorage,
  now: number,
): DemoSnapshot | null {
  const text = storage.getItem(DEMO_IMPORT_KEY);
  if (text === null) {
    return null;
  }
  const snapshot = parse(text, now);
  if (snapshot === null) {
    clearDemoImport(storage);
  }
  return snapshot;
}

export function hasDemoImport(storage: KeyValueStorage, now: number): boolean {
  return readDemoImport(storage, now) !== null;
}

export function clearDemoImport(storage: KeyValueStorage): void {
  storage.removeItem(DEMO_IMPORT_KEY);
}
