import { describe, expect, it } from "vitest";
import { heifWithExif, seoulTiff } from "../test/exifHeif";
import { seoulJpeg } from "../test/exifJpeg";
import { PHOTO_HEAD_BYTES, readPhotoFile } from "../photos/photoExif";
import { keptRanges, mergeRanges } from "./shareKeep";

const samsung = () =>
  heifWithExif(seoulTiff(), {
    layout: "mdat-first",
    imageBytes: PHOTO_HEAD_BYTES * 3,
  });

const length = (ranges: readonly (readonly [number, number])[]) =>
  ranges.reduce((sum, [start, end]) => sum + end - start, 0);

describe("공유받은 사진에서 둘 조각 고르기", () => {
  it("겹치거나 맞닿은 범위를 합치고 파일 밖은 잘라 낸다", () => {
    expect(
      mergeRanges(
        [
          [50, 60],
          [0, 10],
          [10, 20],
          [55, 70],
          [-5, 2],
          [90, 200],
          [30, 30],
        ],
        100,
      ),
    ).toEqual([
      [0, 20],
      [50, 70],
      [90, 100],
    ]);
  });

  it("JPEG와 아이폰 HEIC는 앞부분만 둔다", async () => {
    const jpeg = seoulJpeg();
    expect(await keptRanges(new Blob([jpeg]))).toEqual([[0, jpeg.length]]);
    const iphone = heifWithExif(seoulTiff(), {
      imageBytes: PHOTO_HEAD_BYTES * 2,
    });
    expect(await keptRanges(new Blob([iphone]))).toEqual([
      [0, PHOTO_HEAD_BYTES],
    ]);
  });

  it("삼성 HEIC는 앞부분에 끝의 meta와 Exif 자리를 더한다", async () => {
    const file = samsung();
    const ranges = await keptRanges(new Blob([file]));
    expect(ranges[0]).toEqual([0, PHOTO_HEAD_BYTES]);
    expect(ranges.length).toBeGreaterThan(1);
    // 파일은 768KB가 넘는데 둘 것은 앞부분과 몇 KB뿐이다.
    expect(length(ranges)).toBeLessThan(PHOTO_HEAD_BYTES + 8192);
    expect(ranges.at(-1)?.[1]).toBeLessThanOrEqual(file.length);
  });

  it("고른 조각만으로도 파일 전체와 같은 위치를 읽는다", async () => {
    const file = samsung();
    const ranges = await keptRanges(new Blob([file]));
    // 고르지 않은 자리를 모두 0으로 채운 파일이다.
    const sparse = new Uint8Array(file.length);
    for (const [start, end] of ranges) {
      sparse.set(file.subarray(start, end), start);
    }
    const whole = await readPhotoFile(new Blob([file]));
    expect(whole.type).toBe("heif");
    expect(await readPhotoFile(new Blob([sparse]))).toEqual(whole);
  });

  it("상자가 깨진 HEIC와 모르는 파일은 앞부분만 둔다", async () => {
    const broken = samsung().slice(0, PHOTO_HEAD_BYTES + 100);
    expect(await keptRanges(new Blob([broken]))).toEqual([
      [0, PHOTO_HEAD_BYTES],
    ]);
    expect(await keptRanges(new Blob(["글"]))).toEqual([[0, 3]]);
    expect(await keptRanges(new Blob([]))).toEqual([]);
  });
});
