import { describe, expect, it } from "vitest";
import type { PhotoMeta } from "./photoExif";
import {
  isInKorea,
  photoSpotName,
  photoSpotPin,
  photoTakenText,
  sortPhotos,
} from "./photoSpots";

function at(
  lat: number,
  lng: number,
  takenAt: string | null = null,
): PhotoMeta {
  return { type: "jpeg", position: { lat, lng }, takenAt };
}

// 위도 0.0001도는 약 11m다.
describe("사진 묶기", () => {
  it("100m 안의 사진은 한 자리로 묶고 가운데를 평균으로 둔다", () => {
    const sort = sortPhotos([
      at(35.1587, 129.1604, "2026-12-18T10:00:00"),
      at(35.1593, 129.1604, "2026-12-18T10:05:00"), // 약 67m 북쪽
      at(35.0975, 129.0306, "2026-12-18T15:00:00"), // 자갈치, 멀다
    ]);
    expect(sort.spots).toHaveLength(2);
    expect(sort.spots[0]).toMatchObject({
      key: "photo-0",
      count: 2,
      takenAt: "2026-12-18T10:00:00",
    });
    expect(sort.spots[0]?.position.lat).toBeCloseTo(35.159, 6);
    expect(sort.spots[1]).toMatchObject({ key: "photo-2", count: 1 });
  });

  it("100m를 넘으면 따로 둔다", () => {
    const sort = sortPhotos([at(35.1587, 129.1604), at(35.1598, 129.1604)]);
    expect(sort.spots.map((s) => s.count)).toEqual([1, 1]);
  });

  it("찍은 순서로 보고, 고른 순서가 달라도 결과가 같다", () => {
    const photos = [
      at(35.1587, 129.1604, "2026-12-18T12:00:00"),
      at(35.0975, 129.0306, "2026-12-18T09:00:00"),
      at(35.1588, 129.1605, null),
    ];
    const a = sortPhotos(photos);
    expect(a.spots.map((s) => [s.key, s.count, s.takenAt])).toEqual([
      ["photo-1", 1, "2026-12-18T09:00:00"],
      ["photo-0", 2, "2026-12-18T12:00:00"],
    ]);
  });

  it("위치 없음, 한국 밖, 읽지 못한 HEIC, 모르는 형식은 수만 센다", () => {
    const sort = sortPhotos([
      { type: "jpeg", position: null, takenAt: "2026-12-18T10:00:00" },
      at(35.6812, 139.7671), // 도쿄역
      { type: "heif-unread" },
      { type: "heif", position: null, takenAt: null },
      { type: "unknown" },
      { type: "unknown" },
      at(37.5665, 126.978),
      {
        type: "heif",
        position: { lat: 37.5666, lng: 126.9781 },
        takenAt: null,
      },
    ]);
    expect(sort).toMatchObject({
      noLocation: 2,
      abroad: 1,
      heifUnread: 1,
      unknown: 2,
    });
    // 읽은 HEIC는 JPEG와 같이 묶는다.
    expect(sort.spots).toHaveLength(1);
    expect(sort.spots[0]?.count).toBe(2);
  });

  it("국내 범위는 마라도부터 독도까지 든다", () => {
    expect(isInKorea({ lat: 33.1198, lng: 126.2669 })).toBe(true); // 마라도
    expect(isInKorea({ lat: 37.2411, lng: 131.8647 })).toBe(true); // 독도
    expect(isInKorea({ lat: 38.6, lng: 128.36 })).toBe(true); // 고성
    expect(isInKorea({ lat: 35.6812, lng: 139.7671 })).toBe(false);
    expect(isInKorea({ lat: 31.2304, lng: 121.4737 })).toBe(false); // 상하이
  });
});

describe("사진 자리의 글", () => {
  it("이름은 찍은 날이고, 모르면 비운다", () => {
    expect(photoSpotName("2026-01-05T09:30:00")).toBe("1월 5일 사진");
    expect(photoSpotName(null)).toBe("");
  });

  it("찍은 때는 오전·오후로 쓴다", () => {
    expect(photoTakenText("2026-12-18T00:05:00")).toBe("12월 18일 오전 12:05");
    expect(photoTakenText("2026-12-18T13:30:00")).toBe("12월 18일 오후 1:30");
    expect(photoTakenText(null)).toBeNull();
  });

  it("핀 후보는 위치와 카테고리, 비지 않은 이름만 담는다", () => {
    const position = { lat: 35.1, lng: 129.1 };
    expect(photoSpotPin(position, "  12월 18일 사진 ", "food")).toEqual({
      position,
      category: "food",
      name: "12월 18일 사진",
    });
    expect(photoSpotPin(position, "  ", "other")).toEqual({
      position,
      category: "other",
    });
  });
});

describe("해외 여행의 사진(결정 0088)", () => {
  it("anywhere면 한국 밖 사진도 묶는다", () => {
    const sort = sortPhotos(
      [at(35.6812, 139.7671), at(35.6813, 139.7672), at(37.5665, 126.978)],
      { anywhere: true },
    );
    expect(sort.abroad).toBe(0);
    expect(sort.spots.map((spot) => spot.count)).toEqual([2, 1]);
  });
});
