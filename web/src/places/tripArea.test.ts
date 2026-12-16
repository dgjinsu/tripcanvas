import { describe, expect, it, vi } from "vitest";
import type { LatLng, Place } from "../api/endpoints";
import { createPlaceResolver } from "./placeResolver";
import { createPlaceSearchBox } from "./placeSearchBox";
import { place } from "./testPlaces";
import {
  createTripArea,
  placeByName,
  regionQuery,
  splitRegionQuery,
} from "./tripArea";

const BUSAN: LatLng = { lat: 35.16, lng: 129.12 };
const JEJU: LatLng = { lat: 33.38, lng: 126.55 };

function at(id: string, name: string, { lat, lng }: LatLng): Place {
  return { ...place(id, name), lat, lng };
}

const centerKey = (center?: LatLng) =>
  center ? `@${center.lat},${center.lng}` : "";

/**
 * 카카오 검색을 흉내 낸다. 열쇠는 `검색어`거나 `검색어@위도,경도`다. 값은 쪽마다의 장소다.
 * 정하지 않은 검색은 결과가 없다.
 */
function kakao(answers: Record<string, Place[][]>) {
  return {
    searchPlaces: vi.fn((query: string, page: number, center?: LatLng) => {
      const pages = answers[query + centerKey(center)] ?? [];
      return Promise.resolve({
        places: pages[page - 1] ?? [],
        isEnd: page >= pages.length,
      });
    }),
  };
}

const REGIONS = {
  부산: [[at("b", "해운대해수욕장", BUSAN)]],
  제주: [[at("j", "한라산", JEJU)]],
};

const FAR = at("seoul", "스타벅스 서울점", { lat: 37.6, lng: 127 });
const NEAR = at("busan", "스타벅스 광안점", BUSAN);

describe("핀에 남길 검색어", () => {
  it("지역을 앞에 붙인다", () => {
    expect(regionQuery("부산", "스타벅스")).toBe("부산 스타벅스");
  });

  it("이미 지역으로 시작하거나, 지역이 길거나, 100자를 넘으면 붙이지 않는다", () => {
    expect(regionQuery("부산", "부산")).toBeNull();
    expect(regionQuery("부산", "부산 스타벅스")).toBeNull();
    expect(regionQuery("부산", "부산역")).toBe("부산 부산역");
    expect(regionQuery("부산 거제 통영 여수", "시장")).toBeNull();
    expect(regionQuery("부산", "가".repeat(97))).toHaveLength(100);
    expect(regionQuery("부산", "가".repeat(98))).toBeNull();
    expect(regionQuery("", "시장")).toBeNull();
  });

  it("붙인 검색어는 다시 지역과 이름으로 나뉜다", () => {
    for (const [region, name] of [
      ["부산", "스타벅스"],
      ["부산 해운대", "할매 국밥"],
      ["제주도 서귀포시 성산읍", "카페"],
    ] as const) {
      expect(splitRegionQuery(regionQuery(region, name)!)).toContainEqual({
        region,
        name,
      });
    }
    expect(splitRegionQuery("스타벅스")).toEqual([]);
    expect(splitRegionQuery("가 나 다 라 마")).toHaveLength(3);
  });
});

describe("이름이 같은 곳", () => {
  const area = { region: "부산", center: BUSAN };
  const market = at("1", "부산 중앙시장", BUSAN);

  it("지역 안에 하나만 있으면 준다. 지역 이름이 앞에 붙은 이름도 같다", () => {
    const far = at("2", "중앙시장", JEJU);
    expect(placeByName([far, market], "중앙 시장", area)).toBe(market);
    expect(placeByName([market], "부산 중앙시장", area)).toBe(market);
  });

  it("둘이거나, 지역 밖이거나, 이름이 다르거나, 지역을 모르면 고르지 않는다", () => {
    const twin = at("3", "중앙시장", BUSAN);
    expect(placeByName([market, twin], "중앙시장", area)).toBeNull();
    expect(placeByName([at("2", "중앙시장", JEJU)], "중앙시장", area)).toBe(
      null,
    );
    expect(placeByName([NEAR], "스타벅스", area)).toBeNull();
    expect(placeByName([market], "중앙시장", undefined)).toBeNull();
    // "부산역"에서 "부산"을 떼지 않는다.
    expect(placeByName([at("4", "역", BUSAN)], "부산역", area)).toBeNull();
  });
});

describe("여행 지역에서 가까운 장소 먼저 찾기", () => {
  it("지역의 중심 좌표를 함께 보내고, 지역은 한 번만 찾는다", async () => {
    const search = kakao({
      ...REGIONS,
      스타벅스: [[FAR]],
      [`스타벅스${centerKey(BUSAN)}`]: [[NEAR]],
    });
    const nearby = createTripArea(search, " 부산 ");

    await expect(nearby.searchPlaces("스타벅스", 1)).resolves.toMatchObject({
      places: [NEAR],
      pinQuery: "부산 스타벅스",
      area: { region: "부산", center: BUSAN },
    });
    await nearby.searchPlaces("시장", 1);
    expect(search.searchPlaces.mock.calls).toEqual([
      ["부산", 1],
      ["스타벅스", 1, BUSAN],
      ["시장", 1, BUSAN],
    ]);
  });

  it("중심은 결과들의 중앙값이다. 동떨어진 하나에 끌려가지 않는다", async () => {
    const search = kakao({
      부산: [
        [
          at("1", "a", { lat: 37.5, lng: 127 }),
          at("2", "b", { lat: 35.1, lng: 129.0 }),
          at("3", "c", { lat: 35.2, lng: 129.1 }),
        ],
      ],
    });
    await expect(
      createTripArea(search, "부산").centerOf("부산"),
    ).resolves.toEqual({ lat: 35.2, lng: 129 });
  });

  it("지역을 못 찾거나 지역 검색이 실패하면 좌표 없이 찾고, 실패는 다음에 다시 찾는다", async () => {
    const none = kakao({ 스타벅스: [[FAR]] });
    const result = await createTripArea(none, "어딘가").searchPlaces(
      "스타벅스",
      1,
    );
    expect(result).toEqual({ places: [FAR], isEnd: true });

    const search = kakao({ ...REGIONS, 스타벅스: [[FAR]] });
    search.searchPlaces.mockRejectedValueOnce(new Error("down"));
    const nearby = createTripArea(search, "부산");
    await expect(nearby.searchPlaces("스타벅스", 1)).resolves.toEqual({
      places: [FAR],
      isEnd: true,
    });
    await nearby.searchPlaces("시장", 1);
    expect(search.searchPlaces).toHaveBeenLastCalledWith("시장", 1, BUSAN);
  });

  it("지역을 고치면 다음 검색부터 새 지역이고, 이어 받는 쪽은 처음 지역이다", async () => {
    const search = kakao(REGIONS);
    const area = createTripArea(search, "부산");
    const first = await area.searchPlaces("스타벅스", 1);

    area.setRegion("제주");
    await expect(
      area.searchPlaces("스타벅스", 2, first.area),
    ).resolves.toMatchObject({
      pinQuery: "부산 스타벅스",
    });
    expect(search.searchPlaces).toHaveBeenLastCalledWith("스타벅스", 2, BUSAN);
    await expect(area.searchPlaces("스타벅스", 1)).resolves.toMatchObject({
      pinQuery: "제주 스타벅스",
    });
    expect(search.searchPlaces).toHaveBeenLastCalledWith("스타벅스", 1, JEJU);
  });

  it("지역을 고치는 순간 늦게 온 지역 검색이 있어도 검색칸의 다음 쪽은 1쪽의 지역으로 찾는다", async () => {
    vi.useFakeTimers();
    try {
      const jejuCafe = at("jc", "카페 제주", JEJU);
      const search = kakao({
        ...REGIONS,
        [`카페${centerKey(JEJU)}`]: [[jejuCafe], []],
      });
      const answer = search.searchPlaces.getMockImplementation()!;
      let arriveBusan!: () => void;
      const busanLate = new Promise<void>((resolve) => {
        arriveBusan = resolve;
      });
      search.searchPlaces.mockImplementation(async (query, page, center) => {
        if (query === "부산") {
          await busanLate;
        }
        return answer(query, page, center);
      });
      const area = createTripArea(search, "부산");
      const box = createPlaceSearchBox(area);
      const type = async (text: string) => {
        box.setInput(text);
        await vi.advanceTimersByTimeAsync(300);
      };

      await type("카페");
      area.setRegion("제주");
      await type("다른 말");
      await type("카페");
      expect(box.getState()).toMatchObject({
        places: [jejuCafe],
        pinQuery: "제주 카페",
      });
      arriveBusan();
      await vi.advanceTimersByTimeAsync(0);
      box.loadMore();
      await vi.advanceTimersByTimeAsync(0);

      expect(search.searchPlaces).toHaveBeenLastCalledWith("카페", 2, JEJU);
      expect(box.getState()).toMatchObject({ page: 2, pinQuery: "제주 카페" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("사람이 지역을 이미 적었으면 적은 그대로 좌표 없이 찾는다", async () => {
    const search = kakao(REGIONS);
    const result = await createTripArea(search, "부산").searchPlaces(
      "부산 스타벅스",
      1,
    );
    expect(search.searchPlaces).toHaveBeenLastCalledWith("부산 스타벅스", 1);
    expect(result.pinQuery).toBeUndefined();
    expect(result.area).toEqual({ region: "부산", center: BUSAN });
  });
});

describe("핀 다시 찾기", () => {
  const answers = {
    ...REGIONS,
    스타벅스: [[FAR]],
    "부산 스타벅스": [[at("x", "스타벅스 서면점", BUSAN)]],
    [`스타벅스${centerKey(BUSAN)}`]: [[], [NEAR]],
    "부산 자갈치시장": [[at("jagalchi", "자갈치시장", BUSAN)]],
  };

  /** 다른 사람의 화면. 지금 여행 지역은 `region`이다 */
  function otherScreen(region: string) {
    const search = kakao(answers);
    const resolver = createPlaceResolver(search, {
      centers: createTripArea(search, region),
    });
    return { search, resolver };
  }

  it("지역을 붙인 검색어 그대로 나오면 더 부르지 않는다", async () => {
    const { search, resolver } = otherScreen("부산");
    await expect(
      resolver.resolveKakaoPin({
        placeId: "jagalchi",
        query: "부산 자갈치시장",
      }),
    ).resolves.toMatchObject({ name: "자갈치시장" });
    expect(search.searchPlaces).toHaveBeenCalledTimes(1);
  });

  it.each(["부산", "제주", "없는 지역"])(
    "지금 여행 지역이 %s이어도 핀에 적힌 지역에서 가까운 순서로 찾는다",
    async (region) => {
      const { search, resolver } = otherScreen(region);
      await expect(
        resolver.resolveKakaoPin({ placeId: "busan", query: "부산 스타벅스" }),
      ).resolves.toEqual(NEAR);
      expect(search.searchPlaces.mock.calls).toEqual([
        ["부산 스타벅스", 1],
        ["부산", 1],
        ["스타벅스", 1, BUSAN],
        ["스타벅스", 2, BUSAN],
      ]);
    },
  );

  it("지역 없이 저장한 옛 핀은 지금처럼 찾는다", async () => {
    const { search, resolver } = otherScreen("부산");
    await expect(
      resolver.resolveKakaoPin({ placeId: "seoul", query: "스타벅스" }),
    ).resolves.toEqual(FAR);
    await expect(
      resolver.resolveKakaoPin({ placeId: "gone", query: "스타벅스" }),
    ).resolves.toBeNull();
    expect(search.searchPlaces.mock.calls).toEqual([["스타벅스", 1]]);
  });

  it("지역 검색이 실패하면 못 찾음이 아니라 실패다. 다시 부르면 찾는다", async () => {
    const { search, resolver } = otherScreen("부산");
    const answer = search.searchPlaces.getMockImplementation()!;
    let down = true;
    search.searchPlaces.mockImplementation((query, page, center) =>
      down && query === "부산"
        ? Promise.reject(new Error("down"))
        : answer(query, page, center),
    );
    const ref = { placeId: "busan", query: "부산 스타벅스" };
    await expect(resolver.resolveKakaoPin(ref)).rejects.toThrow("down");
    down = false;
    await expect(resolver.resolveKakaoPin(ref)).resolves.toEqual(NEAR);
  });

  it("가까운 순서로 찾은 결과의 pinQuery로 만든 핀은 다른 화면에서 다시 찾아진다", async () => {
    const mine = createTripArea(kakao(answers), "부산");
    await mine.searchPlaces("스타벅스", 1);
    const found = await mine.searchPlaces("스타벅스", 2);
    const { resolver } = otherScreen("제주");
    await expect(
      resolver.resolveKakaoPin({
        placeId: found.places[0]!.placeId,
        query: found.pinQuery!,
      }),
    ).resolves.toEqual(found.places[0]);
  });
});
