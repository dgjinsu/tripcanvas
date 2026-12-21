// 고른 사진들을 찍은 자리로 묶는다(결정 0076). React, DOM, Yjs를 가져오지 않는 순수 함수다.
import type { Category, NewPin } from "../collab/pins";
import { distanceMeters } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { PhotoMeta } from "./photoExif";

/** 한 번에 읽는 사진 수. 넘는 것은 빼고 알린다 */
export const PHOTO_PICK_MAX = 50;
/** 이 거리(m) 안에서 찍은 사진은 한 자리로 묶는다 */
export const SPOT_RADIUS_METERS = 100;

/**
 * 카카오맵이 그리는 국내 범위를 넉넉히 감싼 사각형이다. 제주 남쪽 마라도부터 독도까지 든다.
 * 대마도와 북한 일부도 들지만 사각형이라 감수한다.
 */
const KOREA = { south: 33.0, north: 38.7, west: 124.5, east: 132.0 };

export function isInKorea(position: LatLng): boolean {
  return (
    position.lat >= KOREA.south &&
    position.lat <= KOREA.north &&
    position.lng >= KOREA.west &&
    position.lng <= KOREA.east
  );
}

export interface PhotoSpot {
  /** 묶음 안에서 처음 나온 사진의 번호로 짓는다. 한 번 고른 묶음 안에서만 다르다 */
  key: string;
  /** 묶인 사진 위치의 평균 */
  position: LatLng;
  /** 묶인 사진 수 */
  count: number;
  /** 가장 이른 찍은 시각. `YYYY-MM-DDTHH:MM:SS`. 모르면 null */
  takenAt: string | null;
}

export interface PhotoSort {
  spots: PhotoSpot[];
  /** 읽었는데 위치가 없는 사진 수. JPEG와 HEIC를 같이 센다 */
  noLocation: number;
  /** 한국 밖에서 찍은 사진 수 */
  abroad: number;
  /** 상자가 깨졌거나 Exif 자리를 따라가지 못한 HEIC·HEIF 사진 수 */
  heifUnread: number;
  /** 읽을 수 없는 형식이나 깨진 파일 수 */
  unknown: number;
}

/**
 * 사진들을 나누고, 위치가 있는 국내 사진은 100m 안끼리 묶는다.
 * 찍은 순서(모르면 고른 순서 뒤)로 보며, 지금까지의 묶음 가운데 가운데가 100m 안인 첫 묶음에 넣는다.
 * 같은 사진들이면 늘 같은 결과다.
 * `anywhere`면 한국 밖 사진도 묶는다. 해외 여행의 지도는 온 세계를 그린다(결정 0088).
 */
export function sortPhotos(
  photos: readonly PhotoMeta[],
  { anywhere = false }: { anywhere?: boolean } = {},
): PhotoSort {
  const result: PhotoSort = {
    spots: [],
    noLocation: 0,
    abroad: 0,
    heifUnread: 0,
    unknown: 0,
  };
  const located: { index: number; position: LatLng; takenAt: string | null }[] =
    [];
  photos.forEach((meta, index) => {
    if (meta.type === "heif-unread") {
      result.heifUnread++;
    } else if (meta.type === "unknown") {
      result.unknown++;
    } else if (meta.position === null) {
      result.noLocation++;
    } else if (!anywhere && !isInKorea(meta.position)) {
      result.abroad++;
    } else {
      located.push({ index, position: meta.position, takenAt: meta.takenAt });
    }
  });
  located.sort(
    (a, b) => compareTaken(a.takenAt, b.takenAt) || a.index - b.index,
  );

  const groups: {
    first: number;
    members: LatLng[];
    center: LatLng;
    takenAt: string | null;
  }[] = [];
  for (const photo of located) {
    const group = groups.find(
      (g) => distanceMeters(g.center, photo.position) <= SPOT_RADIUS_METERS,
    );
    if (group) {
      group.members.push(photo.position);
      group.center = average(group.members);
      group.first = Math.min(group.first, photo.index);
      if (compareTaken(photo.takenAt, group.takenAt) < 0) {
        group.takenAt = photo.takenAt;
      }
    } else {
      groups.push({
        first: photo.index,
        members: [photo.position],
        center: photo.position,
        takenAt: photo.takenAt,
      });
    }
  }
  result.spots = groups.map((g) => ({
    key: `photo-${g.first}`,
    position: g.center,
    count: g.members.length,
    takenAt: g.takenAt,
  }));
  return result;
}

/** 이른 시각이 앞이다. 모르는 시각은 맨 뒤다 */
function compareTaken(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function average(points: readonly LatLng[]): LatLng {
  const sum = points.reduce(
    (acc, p) => ({ lat: acc.lat + p.lat, lng: acc.lng + p.lng }),
    { lat: 0, lng: 0 },
  );
  return { lat: sum.lat / points.length, lng: sum.lng / points.length };
}

/** 찍은 날로 지은 핀 이름. "12월 18일 사진". 시각을 모르면 빈 글이다 */
export function photoSpotName(takenAt: string | null): string {
  const match = takenAt?.match(/^\d{4}-(\d{2})-(\d{2})T/);
  if (!match) {
    return "";
  }
  return `${Number(match[1])}월 ${Number(match[2])}일 사진`;
}

/** 확인 목록에 적는 찍은 때. "12월 18일 오전 10:30" */
export function photoTakenText(takenAt: string | null): string | null {
  const match = takenAt?.match(/^\d{4}-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) {
    return null;
  }
  const hour = Number(match[3]);
  const half = hour < 12 ? "오전" : "오후";
  const shown = hour % 12 === 0 ? 12 : hour % 12;
  return `${Number(match[1])}월 ${Number(match[2])}일 ${half} ${shown}:${match[4]}`;
}

/** 묶음 하나를 직접 핀 후보로. 이름은 사람이 고친 글이다. 비었으면 이름 없이 넣는다 */
export function photoSpotPin(
  position: LatLng,
  name: string,
  category: Category,
): NewPin {
  const trimmed = name.trim();
  return { position, category, ...(trimmed ? { name: trimmed } : {}) };
}
