// 여행 기록(결정 0082). 내보내기와 같은 일정(`buildItinerary`, 결정 0065)으로 기록의 내용을 만들고,
// 링크로 연 기록을 화면에 그릴 값으로 바꾼다. React 없이 계산만 한다.
// 기록은 API 서버에 남는 것이라 카카오에서 받은 값(이름, 주소, 좌표)을 넣지 않는다(결정 0007).
// 투표, 표, 가계부, 댓글은 일정에 없어서 들어갈 길이 없다. 참여자 이름은 만든 사람이 켤 때만 넣는다.
import type {
  RecapContent,
  RecapDay,
  RecapPlace,
  RecapStop,
} from "../api/endpoints";
import type { Pin } from "../collab/pins";
import type { ExportPlace, Itinerary } from "../export/itinerary";
import { dayColor } from "../trip/dayColors";
import { addDays, formatDate } from "../trip/days";
import { googleMapsLink } from "../trip/mapLinks";

/** 기록 하나에 고르는 사진 수. 서버의 상한과 같다 */
export const RECAP_MAX_PHOTOS = 12;
/** 처음 열 때 골라 두는 사진 수. 곳마다 첫 장이다 */
export const RECAP_DEFAULT_PHOTOS = 6;

/** 서버가 받는 글자 수(API의 입력 규칙) */
const LIMITS = { name: 100, visit: 20, memo: 500, person: 30 } as const;

/** 핀 id → 그 핀 페이지에 올린 사진 id. 페이지에 나온 차례다 */
export type PagePhotos = ReadonlyMap<string, readonly string[]>;

/** 글자(코드 포인트)로 센 앞부분. 서버도 글자로 센다 */
function clip(text: string, max: number): string {
  // eslint-disable-next-line no-control-regex -- 서버가 받지 않는 NUL을 뗀다
  const clean = text.replace(/\u0000/g, "").trim();
  const chars = Array.from(clean);
  return chars.length > max ? chars.slice(0, max).join("").trim() : clean;
}

function clipOrNull(text: string | null, max: number): string | null {
  if (text === null) {
    return null;
  }
  const clipped = clip(text, max);
  return clipped === "" ? null : clipped;
}

/** 카카오 장소 id. 서버는 숫자만 받는다. 링크를 만들 때만 쓴다 */
function kakaoPlaceId(pin: Pin | undefined): string | null {
  return pin?.kind === "kakao" && /^\d{1,20}$/.test(pin.kakao.placeId)
    ? pin.kakao.placeId
    : null;
}

function toPlace(place: ExportPlace, pin: Pin | undefined): RecapPlace {
  return {
    name: clip(place.name, LIMITS.name) || "이름 없는 장소",
    kakaoPlaceId: kakaoPlaceId(pin),
    lat: place.position?.lat ?? null,
    lng: place.position?.lng ?? null,
  };
}

/** 사진을 고를 곳 하나. 일정에 나온 차례다 */
export interface PhotoPlace {
  pinId: string;
  name: string;
  photoIds: readonly string[];
}

/**
 * 기록의 한 곳이 사진을 찾을 핀 페이지. 보통은 그 핀이다.
 * 투표로 정한 자리는 자리 핀과 정한 장소 핀의 페이지 둘이다. 사진은 대개 장소 핀의 페이지에 있다(결정 0062).
 */
function pagePinIds(stopId: string, byId: ReadonlyMap<string, Pin>): string[] {
  const choice = byId.get(stopId)?.slot?.choice?.pinId;
  return choice && choice !== stopId ? [stopId, choice] : [stopId];
}

/** 한 곳의 사진. 페이지에 나온 차례이고 같은 사진은 한 번이다 */
function stopPhotoIds(
  stopId: string,
  byId: ReadonlyMap<string, Pin>,
  photos: PagePhotos,
): string[] {
  const ids = pagePinIds(stopId, byId).flatMap((id) => photos.get(id) ?? []);
  return [...new Set(ids)];
}

/** 정할 자리를 뺀, 일정에 들어간 곳. 두 번 가도 한 번이다 */
function visitedStops(itinerary: Itinerary): ExportPlace[] {
  const stops = new Map<string, ExportPlace>();
  for (const day of itinerary.days) {
    for (const stop of day.stops) {
      if (!stop.open && !stops.has(stop.id)) {
        stops.set(stop.id, stop);
      }
    }
  }
  return [...stops.values()];
}

/** 사진을 찾을 핀 페이지의 핀 id. 일정에 나온 차례다 */
export function visitedPinIds(
  itinerary: Itinerary,
  pins: readonly Pin[],
): string[] {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const ids = visitedStops(itinerary).flatMap((stop) =>
    pagePinIds(stop.id, byId),
  );
  return [...new Set(ids)];
}

/** 사진이 있는 곳과 그 사진. 같은 사진은 처음 나온 곳에만 둔다 */
export function photoPlaces(
  itinerary: Itinerary,
  pins: readonly Pin[],
  photos: PagePhotos,
): PhotoPlace[] {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const seen = new Set<string>();
  const places: PhotoPlace[] = [];
  for (const stop of visitedStops(itinerary)) {
    const ids = stopPhotoIds(stop.id, byId, photos).filter(
      (id) => !seen.has(id),
    );
    ids.forEach((id) => seen.add(id));
    if (ids.length > 0) {
      places.push({ pinId: stop.id, name: stop.name, photoIds: ids });
    }
  }
  return places;
}

/**
 * 처음 골라 둘 사진. 올린 기록이 있으면 그때 고른 것 가운데 아직 있는 것이다.
 * 없으면 곳마다 첫 장을 6장까지 고른다.
 */
export function defaultPicks(
  places: readonly PhotoPlace[],
  published: readonly string[],
): string[] {
  const all = new Set(places.flatMap((place) => place.photoIds));
  const kept = published.filter((id) => all.has(id));
  if (published.length > 0) {
    return kept.slice(0, RECAP_MAX_PHOTOS);
  }
  return places
    .map((place) => place.photoIds[0])
    .filter((id): id is string => id !== undefined)
    .slice(0, RECAP_DEFAULT_PHOTOS);
}

export interface BuildRecapInput {
  itinerary: Itinerary;
  pins: readonly Pin[];
  photos: PagePhotos;
  /** 고른 사진 id */
  picked: ReadonlySet<string>;
  /** 넣을 참여자 이름. 넣지 않으면 null이다 */
  people: readonly string[] | null;
}

/**
 * 올릴 기록의 내용. 정할 자리는 뺀다. 간 곳도 묵은 곳도 없는 Day는 뺀다.
 * 방문 시각은 사람이 적은 것만 넣는다. "빨라도" 도착 시각은 어림한 값이라 기록에 맞지 않는다.
 * 고른 사진은 그 사진이 처음 나온 곳에 붙인다.
 */
export function buildRecap({
  itinerary,
  pins,
  photos,
  picked,
  people,
}: BuildRecapInput): RecapContent {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const used = new Set<string>();
  const photosOf = (pinId: string) => {
    const ids = stopPhotoIds(pinId, byId, photos).filter(
      (id) => picked.has(id) && !used.has(id),
    );
    const room = RECAP_MAX_PHOTOS - used.size;
    const taken = ids.slice(0, Math.max(0, room));
    taken.forEach((id) => used.add(id));
    return taken;
  };

  const days: RecapDay[] = itinerary.days
    .map((day): RecapDay => {
      const stops = day.stops
        .filter((stop) => !stop.open)
        .map((stop): RecapStop => ({
          ...toPlace(stop, byId.get(stop.id)),
          visit: clipOrNull(stop.visit, LIMITS.visit),
          memo: clipOrNull(stop.memo, LIMITS.memo),
          photoIds: photosOf(stop.id),
        }));
      const night = day.night?.place;
      return {
        number: day.number,
        stops,
        night: night && !night.open ? toPlace(night, byId.get(night.id)) : null,
      };
    })
    .filter((day) => day.stops.length > 0 || day.night !== null);

  const names = people
    ?.map((name) => clip(name, LIMITS.person))
    .filter((name) => name !== "");
  return { days, people: names && names.length > 0 ? names : null };
}

/** 링크로 여는 기록과 미리 보기가 함께 그리는 값. 서버가 준 것이든 이 화면이 만든 것이든 같다 */
export interface RecapDocument extends RecapContent {
  title: string;
  startDate: string;
  endDate: string;
  region: string;
  /** 여행 나라. ISO 3166-1 alpha-2이고 없으면 국내다(결정 0088) */
  country?: string;
}

/** "Day 1 · 3월 14일(토)" */
export function recapDayHeading(startDate: string, number: number): string {
  return `Day ${number} · ${formatDate(addDays(startDate, number - 1))}`;
}

/**
 * 카카오맵 링크. 장소 id나 사람이 찍은 좌표로 만든다. 둘 다 없으면 null이다.
 * 해외 여행이면 좌표는 구글 지도로 연다(결정 0088). 카카오 장소 id는 그대로 카카오맵이다.
 * 서버가 준 값을 주소에 그대로 넣지 않는다. 장소 id는 숫자인지 다시 보고, 좌표는 숫자로 쓴다.
 */
export function recapPlaceLink(
  place: RecapPlace,
  overseas = false,
): string | null {
  if (place.kakaoPlaceId !== null && /^\d{1,20}$/.test(place.kakaoPlaceId)) {
    return `https://place.map.kakao.com/${place.kakaoPlaceId}`;
  }
  if (
    overseas &&
    place.lat !== null &&
    place.lng !== null &&
    Number.isFinite(place.lat) &&
    Number.isFinite(place.lng)
  ) {
    return googleMapsLink({ lat: place.lat, lng: place.lng });
  }
  if (Number.isFinite(place.lat) && Number.isFinite(place.lng)) {
    const name = encodeURIComponent(place.name.replaceAll(",", " "));
    return `https://map.kakao.com/link/map/${name},${String(place.lat)},${String(place.lng)}`;
  }
  return null;
}

export interface RecapMapPoint {
  lat: number;
  lng: number;
  /** 그날 몇 번째 곳인지. 목록의 번호와 같다 */
  label: string;
}

export interface RecapMapLine {
  day: number;
  color: string;
  points: RecapMapPoint[];
}

/**
 * 지도에 그릴 곳. 사람이 찍은 좌표가 있는 곳만 그린다. 카카오 핀의 좌표는 저장할 수 없다(결정 0007, 0082).
 * 선은 그날 그린 곳을 차례대로 잇는다. 그리지 못한 곳은 건너뛴다.
 */
export function recapMapLines(days: readonly RecapDay[]): {
  lines: RecapMapLine[];
  /** 지도에 없는 곳의 수 */
  missing: number;
} {
  let missing = 0;
  const lines = days
    .map((day): RecapMapLine => {
      const points: RecapMapPoint[] = [];
      day.stops.forEach((stop, index) => {
        if (Number.isFinite(stop.lat) && Number.isFinite(stop.lng)) {
          points.push({
            lat: stop.lat!,
            lng: stop.lng!,
            label: String(index + 1),
          });
        } else {
          missing += 1;
        }
      });
      return { day: day.number, color: dayColor(day.number), points };
    })
    .filter((line) => line.points.length > 0);
  return { lines, missing };
}

/** 기록에 든 사진 수 */
export function recapPhotoCount(content: RecapContent): number {
  return content.days.reduce(
    (sum, day) =>
      sum + day.stops.reduce((count, stop) => count + stop.photoIds.length, 0),
    0,
  );
}
