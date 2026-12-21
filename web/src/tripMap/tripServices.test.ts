import { afterEach, describe, expect, it, vi } from "vitest";
import { PLACE_SEARCH_ATTRIBUTION } from "../places/placeSearch";
import { WORLD_SEARCH_ATTRIBUTION } from "../places/worldPlaceSearch";
import { fakeFetch } from "../test/helpers";
import { createApiServices } from "./tripServices";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("여행 나라에 따른 서비스(결정 0088)", () => {
  it("국내 여행은 카카오 검색과 가까운 역, 이동 시간을 쓴다", () => {
    const services = createApiServices("t-1", "token");
    expect(services.searchSource).toBe(PLACE_SEARCH_ATTRIBUTION);
    expect(services.nearestStation).not.toBeNull();
    expect(services.travelTime).not.toBeNull();
  });

  it("해외 여행은 해외 장소 검색을 부르고 카카오에만 있는 기능을 끈다", async () => {
    const api = fakeFetch({
      "GET /api/places/world/search?query=Dotonbori": {
        status: 200,
        body: {
          places: [
            {
              osmId: "node/2",
              name: "Dotonbori",
              category: "관광지",
              address: "Osaka, Japan",
              lat: 34.6687,
              lng: 135.5013,
              countryCode: "JP",
            },
          ],
        },
      },
    });
    vi.stubGlobal("fetch", api.fetch);
    const services = createApiServices("t-1", "token", "JP");

    expect(services.searchSource).toBe(WORLD_SEARCH_ATTRIBUTION);
    expect(services.nearestStation).toBeNull();
    expect(services.travelTime).toBeNull();
    const result = await services.search.searchPlaces("Dotonbori", 1);
    expect(result.places.map((place) => place.osm)).toEqual(["node/2"]);
    expect(api.calls[0]?.headers).toMatchObject({
      Authorization: "Bearer token",
    });
  });
});
