import { describe, expect, it } from "vitest";
import {
  fitLongSide,
  isExternalImageUrl,
  isTripPhotoUrl,
  PHOTO_MAX_SIDE,
} from "./photoUrls";

const TRIP = "01900000-0000-7000-8000-00000000f006";
const PHOTO = "01900000-0000-7000-8000-0000000000aa";

describe("fitLongSide", () => {
  it("긴 변을 2000px로 줄이고 비율을 지킨다", () => {
    expect(fitLongSide({ width: 4032, height: 3024 })).toEqual({
      width: 2000,
      height: 1500,
    });
    expect(fitLongSide({ width: 3000, height: 6000 })).toEqual({
      width: 1000,
      height: 2000,
    });
  });

  it("작은 사진은 그대로 둔다", () => {
    expect(fitLongSide({ width: 2000, height: 10 })).toEqual({
      width: 2000,
      height: 10,
    });
    expect(fitLongSide({ width: 640, height: 480 })).toEqual({
      width: 640,
      height: 480,
    });
  });

  it("아주 긴 사진도 짧은 변이 1px보다 작아지지 않는다", () => {
    expect(fitLongSide({ width: 100_000, height: 10 })).toEqual({
      width: PHOTO_MAX_SIDE,
      height: 1,
    });
  });

  it("크기가 0이면 RangeError", () => {
    expect(() => fitLongSide({ width: 0, height: 10 })).toThrow(RangeError);
    expect(() => fitLongSide({ width: Number.NaN, height: 10 })).toThrow(
      RangeError,
    );
  });
});

describe("isTripPhotoUrl", () => {
  it("이 여행의 사진 주소만 맞다", () => {
    expect(isTripPhotoUrl(`/api/trips/${TRIP}/photos/${PHOTO}`, TRIP)).toBe(
      true,
    );
    expect(
      isTripPhotoUrl(
        `/api/trips/01900000-0000-7000-8000-000000000001/photos/${PHOTO}`,
        TRIP,
      ),
    ).toBe(false);
    expect(isTripPhotoUrl(`/api/trips/${TRIP}/photos/${PHOTO}?x=1`, TRIP)).toBe(
      false,
    );
    expect(
      isTripPhotoUrl(
        `https://evil.test/api/trips/${TRIP}/photos/${PHOTO}`,
        TRIP,
      ),
    ).toBe(false);
  });
});

describe("isExternalImageUrl", () => {
  it("http와 https만 받는다", () => {
    expect(isExternalImageUrl("https://example.com/a.jpg")).toBe(true);
    expect(isExternalImageUrl("http://example.com/a.jpg")).toBe(true);
    expect(isExternalImageUrl("javascript:alert(1)")).toBe(false);
    expect(isExternalImageUrl("data:image/png;base64,AAAA")).toBe(false);
    expect(isExternalImageUrl("/api/trips/x/photos/y")).toBe(false);
    expect(isExternalImageUrl("")).toBe(false);
  });
});
