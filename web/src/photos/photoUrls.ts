// 사진 크기와 주소 규칙(#21, 결정 0034). React와 DOM을 쓰지 않는 순수 함수다.

/** 올리기 전에 긴 변을 이만큼으로 줄인다(docs/plan.md '위험 요소'의 사진 용량) */
export const PHOTO_MAX_SIDE = 2000;

/** 줄여서 다시 만드는 JPEG의 품질. 2000px 사진이 보통 1MB 안팎이 된다 */
export const PHOTO_JPEG_QUALITY = 0.85;

export interface Size {
  width: number;
  height: number;
}

/** 긴 변이 `max`를 넘으면 비율을 지켜 줄인 크기. 넘지 않으면 그대로다. 크기는 1px 이상의 정수다 */
export function fitLongSide(size: Size, max = PHOTO_MAX_SIDE): Size {
  const { width, height } = size;
  if (!(width > 0) || !(height > 0)) {
    throw new RangeError("사진 크기가 0이다");
  }
  const longSide = Math.max(width, height);
  if (longSide <= max) {
    return { width, height };
  }
  const scale = max / longSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const TRIP_PHOTO_PATTERN = new RegExp(
  `^/api/trips/(${UUID})/photos/(${UUID})$`,
  "i",
);

/** 이 여행에 올린 사진의 주소인가. 서버가 돌려준 `/api/trips/{여행 id}/photos/{사진 id}` 꼴이다 */
export function isTripPhotoUrl(url: string, tripId: string): boolean {
  const match = TRIP_PHOTO_PATTERN.exec(url);
  return match !== null && match[1]?.toLowerCase() === tripId.toLowerCase();
}

/** 바깥 사진 주소(붙여 넣은 글의 그림이나 주소로 넣은 사진). http와 https만 받는다 */
export function isExternalImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}
