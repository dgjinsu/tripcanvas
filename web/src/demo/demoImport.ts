import type * as Y from "yjs";
import type { CreatedTrip, NewTrip } from "../api/endpoints";
import { decodeParticipantToken } from "../auth/participantToken";
import { saveToken, type KeyValueStorage } from "../auth/tokenStorage";
import {
  buildDemoImport,
  countDemoImport,
  snapshotTripDoc,
  type DemoPlace,
} from "../collab/demoImport";
import { summarizeTripCopy } from "../collab/tripCopy";
import { isLatLng } from "../geo/latLng";
import { DOMESTIC } from "../trip/countries";
import { dayCount } from "../trip/days";
import type { TripFormValues } from "../trip/tripForm";
import { copyWarnings } from "../tripCopy/copyTrip";
import {
  decodeBytes,
  encodeBytes,
  savePendingCopy,
} from "../tripCopy/pendingCopy";

// 견본 여행을 내 여행으로 만들기(결정 0102).
//
// 1. 견본 화면의 `카카오로 시작하기`가 견본 문서를 통째로 이 기기에 담는다(`saveDemoImport`).
//    견본은 서버를 부르지 않으므로 로그인했는지 모른다. 늘 카카오 로그인으로 간다.
// 2. 로그인하면 API 서버가 첫 화면으로 보낸다. 약관에 동의한 뒤 담아 둔 것이 있으면 가져오기 화면을 띄운다.
// 3. `importDemo`가 새 여행을 만들고, 새 토큰의 참여자 id로 옮길 바이트를 한 번 짓는다.
//    바이트는 여행 복사의 자리(`tripcanvas.copy.{새 여행 id}`)에 둔다. 넣는 것은 여행 화면이 한다(결정 0079).
// 4. 담아 둔 견본은 여행을 만들거나, 만들지 않기로 하거나, 약관을 거절하거나, 하루가 지나면 지운다.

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

interface StoredSnapshot {
  v: 1;
  savedAt: number;
  trip: DemoSnapshot["trip"];
  me: string;
  names: Record<string, string>;
  places: Record<string, { name: string; lat: number; lng: number }>;
  doc: string;
}

/** 견본 문서를 담는다. 이 기기에 쓰지 못하면 false다 */
export function saveDemoImport(
  storage: KeyValueStorage,
  demo: Omit<DemoSnapshot, "doc" | "savedAt"> & { doc: Y.Doc; now: number },
): boolean {
  const stored: StoredSnapshot = {
    v: 1,
    savedAt: demo.now,
    trip: {
      title: demo.trip.title,
      startDate: demo.trip.startDate,
      endDate: demo.trip.endDate,
      region: demo.trip.region,
    },
    me: demo.me,
    names: { ...demo.names },
    places: Object.fromEntries(
      Object.entries(demo.places).map(([id, place]) => [
        id,
        { name: place.name, ...place.position },
      ]),
    ),
    doc: encodeBytes(snapshotTripDoc(demo.doc)),
  };
  try {
    storage.setItem(DEMO_IMPORT_KEY, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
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

/** 가져오기 폼의 처음 값. 견본의 제목, 기간, 지역이다. 견본은 국내 여행이다 */
export function demoImportFormValues(snapshot: DemoSnapshot): TripFormValues {
  return { ...snapshot.trip, country: DOMESTIC, timeZone: "" };
}

export interface ImportDemoDeps {
  createTrip: (trip: NewTrip) => Promise<CreatedTrip>;
  storage: KeyValueStorage;
  now?: () => number;
  newId?: () => string;
}

/**
 * 새 여행을 만들고 옮길 바이트를 이 기기에 둔다. 담아 둔 견본은 지운다. 만든 여행을 돌려준다.
 * 그 여행으로 가는 것은 부르는 쪽이 한다. `source`는 담아 둔 견본으로 연 문서다(`openTripSnapshot`).
 */
export async function importDemo(
  source: Y.Doc,
  snapshot: DemoSnapshot,
  values: TripFormValues,
  deps: ImportDemoDeps,
): Promise<CreatedTrip> {
  const sourceDays = dayCount(snapshot.trip.startDate, snapshot.trip.endDate);
  const days = dayCount(values.startDate, values.endDate);
  if (sourceDays < 1 || days < 1) {
    throw new RangeError("기간이 틀렸다");
  }
  const created = await deps.createTrip(values);
  const claims = decodeParticipantToken(created.participantToken);
  if (claims === null) {
    throw new Error("API가 준 참여자 토큰을 읽지 못했다");
  }
  saveToken(deps.storage, created.trip.id, created.participantToken);
  const update = buildDemoImport(source, {
    sourceDays,
    dayCount: days,
    participantId: claims.participantId,
    sourceMe: snapshot.me,
    placeOf: (placeId) => snapshot.places[placeId] ?? null,
    nameOf: (participantId) => snapshot.names[participantId] ?? null,
    ...(deps.now ? { now: deps.now } : {}),
    ...(deps.newId ? { newId: deps.newId } : {}),
  });
  savePendingCopy(deps.storage, created.trip.id, update);
  clearDemoImport(deps.storage);
  return created;
}

/** 가져오기 화면의 안내. 무엇을 옮기고 무엇이 빠지는지 */
export function demoImportNotes(
  source: Y.Doc,
  snapshot: DemoSnapshot,
  values: TripFormValues,
): { lines: string[]; warnings: string[] } {
  const sourceDays = dayCount(snapshot.trip.startDate, snapshot.trip.endDate);
  const days = dayCount(values.startDate, values.endDate);
  const summary = summarizeTripCopy(source, sourceDays, Math.max(days, 1));
  const counts = countDemoImport(source, snapshot.me, Math.max(days, 1));
  const lines = [
    `장소 ${summary.pins}곳, 준비물 ${summary.packing}개, 가계부 ${counts.expenses}줄을 Day별 동선, 숙소 확정, 시각과 함께 옮겨요.`,
    `내 표 ${counts.votes}개와 내 댓글 ${counts.comments}개도 옮겨요. 견본 친구의 표와 댓글은 옮기지 않아요.`,
    "견본 친구에게 맡긴 준비물은 맡은 사람을 비워요. 가계부의 낸 사람과 나눌 사람은 모두 나로 바꿔요.",
  ];
  if (days < 1) {
    return { lines, warnings: [] };
  }
  const warnings = copyWarnings(summary);
  if (counts.overflowExpenses > 0) {
    warnings.push(
      `새 기간이 짧아서 가계부 ${counts.overflowExpenses}줄은 Day를 빼고 옮겨요.`,
    );
  }
  return { lines, warnings };
}
