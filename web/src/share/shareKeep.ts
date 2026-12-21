// 공유받은 사진에서 위치를 읽는 데 드는 조각만 고른다(결정 0083).
//
// 서비스 워커(sw/sw.js)가 쓴다. 빌드 때 vite.serviceWorker.ts가 이 파일을 묶어 dist/sw.js에 넣는다.
// 화면과 같은 읽기(`readPhotoBytes`)를 돌려 실제로 읽은 자리만 둔다.
// JPEG와 아이폰 HEIC는 앞 256KB, 삼성 HEIC는 거기에 메타 상자와 Exif 자리가 더해진다.
// 그래서 이 파일은 React, DOM, 다른 화면 코드를 가져오지 않는다.
import { PHOTO_HEAD_BYTES, readPhotoBytes } from "../photos/photoExif";

/** 원래 파일의 `[시작, 끝)`. 끝은 빼고 센다 */
export type KeptRange = readonly [start: number, end: number];

/** 겹치거나 맞닿은 범위를 합치고 앞에서부터 늘어놓는다. 파일 밖은 잘라 낸다 */
export function mergeRanges(
  ranges: readonly KeptRange[],
  size: number,
): KeptRange[] {
  const sorted = ranges
    .map(([start, end]): KeptRange => [Math.max(0, start), Math.min(size, end)])
    .filter(([start, end]) => start < end)
    .sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

/**
 * 위치를 읽을 때 읽는 자리. 앞부분은 늘 든다. 읽다가 실패해도 그때까지 읽은 자리를 준다.
 * 빈 파일이면 빈 목록이다
 */
export async function keptRanges(file: Blob): Promise<KeptRange[]> {
  const ranges: KeptRange[] = [[0, Math.min(file.size, PHOTO_HEAD_BYTES)]];
  await readPhotoBytes(file.size, async (start, end) => {
    ranges.push([start, end]);
    return new Uint8Array(await file.slice(start, end).arrayBuffer());
  });
  return mergeRanges(ranges, file.size);
}
