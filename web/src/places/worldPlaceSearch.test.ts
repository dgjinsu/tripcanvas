import { describe, expect, it, vi } from "vitest";
import type { WorldPlace } from "../api/endpoints";
import { placePinInput } from "./placePin";
import { createWorldArea } from "./worldArea";
import {
  createWorldPlaceSearch,
  hasHangul,
  inCountryFirst,
  worldPlaceToPlace,
  type WorldSearchApi,
} from "./worldPlaceSearch";

function world(
  osmId: string,
  countryCode: string | null,
  lat = 34.7,
  lng = 135.5,
): WorldPlace {
  return {
    osmId,
    name: `place ${osmId}`,
    category: "음식점",
    address: "Osaka, Japan",
    lat,
    lng,
    countryCode,
  };
}

function fakeApi(places: WorldPlace[]): WorldSearchApi & {
  search: ReturnType<typeof vi.fn>;
} {
  return {
    search: vi.fn(() => Promise.resolve({ places })),
    address: () => Promise.resolve({ address: "Paris, France" }),
  };
}

describe("해외 장소 검색 어댑터(결정 0087)", () => {
  it("장소 id는 OpenStreetMap id이고 링크는 openstreetmap.org다", () => {
    expect(worldPlaceToPlace(world("node/1", "JP"))).toEqual({
      placeId: "node/1",
      osm: "node/1",
      name: "place node/1",
      category: "음식점",
      address: "Osaka, Japan",
      roadAddress: null,
      phone: null,
      lat: 34.7,
      lng: 135.5,
      placeUrl: "https://www.openstreetmap.org/node/1",
      countryCode: "JP",
    });
    expect(worldPlaceToPlace(world("way/2", null))).not.toHaveProperty(
      "countryCode",
    );
  });

  it("여행 나라의 결과를 앞에 두고, 나머지는 받은 순서다", () => {
    const places = [
      world("node/1", "US"),
      world("node/2", "FR"),
      world("node/3", null),
      world("node/4", "FR"),
    ].map(worldPlaceToPlace);
    expect(inCountryFirst(places, "FR").map((p) => p.placeId)).toEqual([
      "node/2",
      "node/4",
      "node/1",
      "node/3",
    ]);
  });

  it("1쪽만 부르고 늘 마지막 쪽이다. 가까운 자리를 넘긴다", async () => {
    const api = fakeApi([world("node/1", "US"), world("node/2", "JP")]);
    const search = createWorldPlaceSearch(api, "JP");
    const center = { lat: 34.7, lng: 135.5 };

    const first = await search.searchPlaces("ramen", 1, center);
    expect(first.isEnd).toBe(true);
    expect(first.places.map((p) => p.placeId)).toEqual(["node/2", "node/1"]);
    expect(api.search).toHaveBeenCalledWith("ramen", center);

    expect(await search.searchPlaces("ramen", 2)).toEqual({
      places: [],
      isEnd: true,
    });
    expect(api.search).toHaveBeenCalledTimes(1);
  });

  it("한글이 든 검색어는 한국어 검색으로 보내고 여행 나라를 앞에 둔다(결정 0096)", async () => {
    const api = {
      ...fakeApi([world("node/9", "JP")]),
      searchKorean: vi.fn(() =>
        Promise.resolve({
          places: [world("node/1", "FR"), world("node/2", "JP")],
        }),
      ),
    };
    const search = createWorldPlaceSearch(api, "JP");
    const center = { lat: 34.7, lng: 135.5 };

    const found = await search.searchPlaces("도톤보리", 1, center);
    expect(found.places.map((p) => p.placeId)).toEqual(["node/2", "node/1"]);
    expect(api.searchKorean).toHaveBeenCalledWith("도톤보리", center);
    await search.searchPlaces("Ichiran 라멘", 1);
    expect(api.searchKorean).toHaveBeenLastCalledWith(
      "Ichiran 라멘",
      undefined,
    );

    await search.searchPlaces("Dotonbori", 1);
    expect(api.search).toHaveBeenCalledTimes(1);
    expect(api.searchKorean).toHaveBeenCalledTimes(2);
  });

  it("한국어 검색은 한 번에 하나씩 부른다. 서버가 1초에 한 번씩만 부르기 때문이다", async () => {
    const pending: (() => void)[] = [];
    const api = {
      ...fakeApi([]),
      searchKorean: vi.fn(
        () =>
          new Promise<{ places: WorldPlace[] }>((resolve) => {
            pending.push(() => resolve({ places: [] }));
          }),
      ),
    };
    const search = createWorldPlaceSearch(api, "JP");

    const first = search.searchPlaces("도쿄 타워", 1);
    const second = search.searchPlaces("에펠탑", 1);
    void search.searchPlaces("Osaka", 1);
    await Promise.resolve();
    await Promise.resolve();
    expect(api.searchKorean).toHaveBeenCalledTimes(1);
    expect(api.search).toHaveBeenCalledTimes(1);

    pending[0]?.();
    await first;
    await vi.waitFor(() => expect(api.searchKorean).toHaveBeenCalledTimes(2));
    pending[1]?.();
    await second;
  });

  it("한글은 음절이든 자모든 한글로 본다. 한자와 가나는 아니다", () => {
    expect(hasHangul("에펠탑")).toBe(true);
    expect(hasHangul("ㅇㅅㅋ")).toBe(true);
    expect(hasHangul("Ichiran 라멘")).toBe(true);
    expect(hasHangul("東京タワー")).toBe(false);
    expect(hasHangul("Eiffel Tower")).toBe(false);
  });

  it("주소는 한 줄이고 도로명 주소가 없다", async () => {
    const search = createWorldPlaceSearch(fakeApi([]), "FR");
    expect(await search.addressAt({ lat: 48.8, lng: 2.3 })).toEqual({
      address: "Paris, France",
      roadAddress: null,
    });
  });
});

describe("해외 여행 지역", () => {
  it("지역 이름은 여행 나라 안의 첫 결과로 중심을 잡고 한 번만 찾는다", async () => {
    const api = fakeApi([
      world("node/1", "US", 33.66, -95.55),
      world("node/2", "FR", 48.85, 2.35),
    ]);
    const area = createWorldArea(createWorldPlaceSearch(api, "FR"), "", "FR");
    expect(await area.centerOf("Paris")).toEqual({ lat: 48.85, lng: 2.35 });
    expect(await area.centerOf(" Paris ")).toEqual({ lat: 48.85, lng: 2.35 });
    expect(api.search).toHaveBeenCalledTimes(1);
  });

  it("여행 나라 안에서 못 찾으면 중심이 없고, 좌표 없이 찾는다", async () => {
    const api = fakeApi([world("node/1", "US")]);
    const area = createWorldArea(
      createWorldPlaceSearch(api, "FR"),
      "오사카",
      "FR",
    );
    expect(await area.centerOf("오사카")).toBeNull();
    const result = await area.searchPlaces("cafe", 1);
    expect(result).not.toHaveProperty("area");
    expect(result).not.toHaveProperty("pinQuery");
    expect(api.search).toHaveBeenLastCalledWith("cafe", undefined);
  });

  it("지역을 찾으면 그 자리에서 가까운 결과를 받고, 핀 검색어는 남기지 않는다", async () => {
    const api = fakeApi([world("node/2", "JP", 34.69, 135.5)]);
    const area = createWorldArea(
      createWorldPlaceSearch(api, "JP"),
      "Osaka",
      "JP",
    );
    const result = await area.searchPlaces("ramen", 1);
    expect(result.area).toEqual({
      region: "Osaka",
      center: { lat: 34.69, lng: 135.5 },
    });
    expect(result).not.toHaveProperty("pinQuery");
    expect(api.search).toHaveBeenLastCalledWith("ramen", {
      lat: 34.69,
      lng: 135.5,
    });
  });
});

describe("검색 결과로 만들 핀", () => {
  it("해외 장소는 위치, 이름, OpenStreetMap id를 담은 직접 핀이다. 검색어가 없어도 된다", () => {
    const place = worldPlaceToPlace(world("node/1", "JP"));
    expect(placePinInput(place, undefined)).toEqual({
      position: { lat: 34.7, lng: 135.5 },
      osm: "node/1",
      name: "place node/1",
    });
  });

  it("긴 이름은 100자에서 자르고, 이름이 없으면 넣지 않는다", () => {
    const place = worldPlaceToPlace(world("node/1", "JP"));
    expect(
      placePinInput({ ...place, name: "a".repeat(150) }, null)?.name,
    ).toHaveLength(100);
    expect(placePinInput({ ...place, name: null }, null)).not.toHaveProperty(
      "name",
    );
  });

  it("카카오 장소는 장소 id와 검색어만 담는다. 검색어가 없으면 만들지 않는다", () => {
    const place = {
      ...worldPlaceToPlace(world("node/1", "JP")),
      placeId: "123",
    };
    delete place.osm;
    expect(placePinInput(place, "부산 국밥")).toEqual({
      kakao: { placeId: "123", query: "부산 국밥" },
    });
    expect(placePinInput(place, null)).toBeNull();
  });
});
