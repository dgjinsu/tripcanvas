import { describe, expect, it } from "vitest";
import { distanceMeters, formatKm, routeLegs } from "./distance";

const SEOUL_STATION = { lat: 37.5547, lng: 126.9707 };
const SEOUL_CITY_HALL = { lat: 37.5665, lng: 126.978 };

describe("distanceMeters", () => {
  it("같은 점은 0이다", () => {
    expect(distanceMeters(SEOUL_CITY_HALL, SEOUL_CITY_HALL)).toBe(0);
  });

  it("위도 1도는 약 111km다", () => {
    const d = distanceMeters({ lat: 37, lng: 127 }, { lat: 38, lng: 127 });
    expect(d).toBeGreaterThan(111_000);
    expect(d).toBeLessThan(111_400);
  });

  it("서울역에서 서울시청까지 약 1.5km다. 순서를 바꿔도 같다", () => {
    const d = distanceMeters(SEOUL_STATION, SEOUL_CITY_HALL);
    expect(d).toBeGreaterThan(1_400);
    expect(d).toBeLessThan(1_600);
    expect(distanceMeters(SEOUL_CITY_HALL, SEOUL_STATION)).toBeCloseTo(d, 6);
  });
});

describe("formatKm", () => {
  it("km로 소수 한 자리까지 쓴다", () => {
    expect(formatKm(3_449)).toBe("3.4km");
    expect(formatKm(16_350)).toBe("16.4km");
    expect(formatKm(50)).toBe("0.1km");
    expect(formatKm(49)).toBe("0.1km 미만");
    expect(formatKm(0)).toBe("0.1km 미만");
  });
});

describe("routeLegs", () => {
  const a = { lat: 37, lng: 127 };
  const b = { lat: 37.01, lng: 127 };
  const c = { lat: 37.03, lng: 127 };

  it("구간마다 앞 장소에서 온 거리와 합을 준다", () => {
    const { legs, total } = routeLegs([a, b, c]);
    expect(legs[0]).toBeNull();
    expect(legs[1]).toBeCloseTo(distanceMeters(a, b), 6);
    expect(legs[2]).toBeCloseTo(distanceMeters(b, c), 6);
    expect(total).toBeCloseTo(distanceMeters(a, c), 3);
  });

  it("위치를 모르는 장소는 건너뛰고 앞뒤를 잇는다", () => {
    const { legs, total } = routeLegs([null, a, null, c]);
    expect(legs[0]).toBeNull();
    expect(legs[1]).toBeNull();
    expect(legs[2]).toBeNull();
    expect(legs[3]).toBeCloseTo(distanceMeters(a, c), 6);
    expect(total).toBeCloseTo(distanceMeters(a, c), 6);
  });

  it("장소가 없거나 하나면 합이 0이다", () => {
    expect(routeLegs([])).toEqual({ legs: [], total: 0 });
    expect(routeLegs([a])).toEqual({ legs: [null], total: 0 });
  });
});
