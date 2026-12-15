import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { Pin } from "../collab/pins";
import { kakaoMapLink, phoneHref } from "./pageFacts";

const base = {
  id: "0195f3a2-7c41-4e8a-9d2b-5f6a7b8c9d0e",
  category: "other",
  createdBy: "u1",
  createdAt: 1,
} as const;

const kakaoPin: Pin = {
  ...base,
  kind: "kakao",
  kakao: { placeId: "8146", query: "광안리" },
};

const place: Place = {
  placeId: "8146",
  name: "광안리해수욕장",
  category: null,
  address: null,
  roadAddress: null,
  phone: null,
  lat: 35.15,
  lng: 129.11,
  placeUrl: "https://place.map.kakao.com/8146",
};

describe("kakaoMapLink", () => {
  it("카카오 핀은 찾은 장소 주소를, 못 찾았으면 장소 id로 만든 주소를 쓴다", () => {
    expect(kakaoMapLink(kakaoPin, place, "광안리")).toBe(
      "https://place.map.kakao.com/8146",
    );
    expect(kakaoMapLink(kakaoPin, null, "광안리")).toBe(
      "https://place.map.kakao.com/8146",
    );
    expect(
      kakaoMapLink(kakaoPin, { ...place, placeUrl: "javascript:x" }, "광안리"),
    ).toBe("https://place.map.kakao.com/8146");
  });

  it("직접 핀은 찍은 자리를 띄우고, 위치가 없으면 null이다", () => {
    const dropped: Pin = {
      ...base,
      kind: "dropped",
      position: { lat: 35.1, lng: 129.2 },
    };
    expect(kakaoMapLink(dropped, null, "바다, 계단")).toBe(
      "https://map.kakao.com/link/map/%EB%B0%94%EB%8B%A4%20%20%EA%B3%84%EB%8B%A8,35.1,129.2",
    );
    expect(
      kakaoMapLink({ ...base, kind: "dropped", position: null }, null, "바다"),
    ).toBeNull();
  });
});

describe("phoneHref", () => {
  it("숫자, +, -만 남긴다", () => {
    expect(phoneHref("051-123-4567")).toBe("tel:051-123-4567");
    expect(phoneHref("+82 51 (123) 4567")).toBe("tel:+82511234567");
  });

  it("숫자가 없으면 null이다", () => {
    expect(phoneHref(null)).toBeNull();
    expect(phoneHref("없음")).toBeNull();
  });
});
