import { afterEach, describe, expect, it, vi } from "vitest";
import { PLACE_SEARCH_ATTRIBUTION } from "../places/placeSearch";
import { WORLD_SEARCH_ATTRIBUTION } from "../places/worldPlaceSearch";
import { fakeFetch } from "../test/helpers";
import { createApiServices, WORLD_STATION_ATTRIBUTION } from "./tripServices";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("여행 나라에 따른 서비스(결정 0088)", () => {
  it("국내 여행은 카카오 검색과 가까운 역, 이동 시간을 쓴다", () => {
    const services = createApiServices("t-1", "token");
    expect(services.searchSource).toBe(PLACE_SEARCH_ATTRIBUTION);
    expect(services.stationSource).toBeNull();
    expect(services.travelTime).not.toBeNull();
  });

  it("국내 여행의 가까운 역은 카카오 요청이다", async () => {
    const api = fakeFetch({
      "GET /api/places/nearest-station?lat=35.16&lng=129.16": {
        status: 200,
        body: { name: "해운대역 2호선", distance: 300, walkMinutes: 6 },
      },
    });
    vi.stubGlobal("fetch", api.fetch);
    const services = createApiServices("t-1", "token");

    await expect(
      services.nearestStation({ lat: 35.16, lng: 129.16 }),
    ).resolves.toEqual({
      name: "해운대역 2호선",
      distance: 300,
      walkMinutes: 6,
    });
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
    expect(services.stationSource).toBe(WORLD_STATION_ATTRIBUTION);
    expect(services.travelTime).toBeNull();
    const result = await services.search.searchPlaces("Dotonbori", 1);
    expect(result.places.map((place) => place.osm)).toEqual(["node/2"]);
    expect(api.calls[0]?.headers).toMatchObject({
      Authorization: "Bearer token",
    });
  });

  it("해외 여행의 가까운 역은 OpenStreetMap 요청이고, 한 번에 하나씩 보낸다(결정 0106)", async () => {
    let release: () => void = () => {};
    const api = fakeFetch({
      "GET /api/places/world/nearest-station?lat=34.69&lng=135.5": () =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              status: 200,
              body: { name: "Namba", distance: 420, walkMinutes: 9 },
            });
        }),
      "GET /api/places/world/nearest-station?lat=34.7&lng=135.49": {
        status: 200,
        body: { name: null, distance: null, walkMinutes: null },
      },
    });
    vi.stubGlobal("fetch", api.fetch);
    const services = createApiServices("t-1", "token", "JP");

    const first = services.nearestStation({ lat: 34.69, lng: 135.5 });
    const second = services.nearestStation({ lat: 34.7, lng: 135.49 });
    await vi.waitFor(() => expect(api.calls).toHaveLength(1));
    // 앞 요청이 끝나기 전에는 다음 요청을 보내지 않는다.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.calls).toHaveLength(1);

    release();
    await expect(first).resolves.toEqual({
      name: "Namba",
      distance: 420,
      walkMinutes: 9,
    });
    await expect(second).resolves.toEqual({
      name: null,
      distance: null,
      walkMinutes: null,
    });
    expect(api.calls).toHaveLength(2);
    expect(api.calls[0]?.headers).toMatchObject({
      Authorization: "Bearer token",
    });
  });
});
