import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { fakeFetch, problem } from "../test/helpers";
import {
  createApiPlaceSearch,
  normalizePlaceQuery,
  PLACE_QUERY_MAX_LENGTH,
} from "./placeSearch";
import { page, place } from "./testPlaces";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("createApiPlaceSearch", () => {
  it("검색어와 쪽을 인코딩해 참여자 토큰으로 부른다", async () => {
    const { fetch, calls } = fakeFetch({
      "GET /api/places/search?query=%EB%B6%80%EC%82%B0+%26+%EB%A7%9B%EC%A7%91%2B1&page=2":
        page([place("1")], false),
    });
    vi.stubGlobal("fetch", fetch);
    const search = createApiPlaceSearch(() => "jwt-1");

    await expect(search.searchPlaces("부산 & 맛집+1", 2)).resolves.toEqual({
      places: [place("1")],
      isEnd: false,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers).toMatchObject({ Authorization: "Bearer jwt-1" });
  });

  it("중심 좌표가 있으면 lat과 lng을 함께 보낸다", async () => {
    const { fetch } = fakeFetch({
      "GET /api/places/search?query=a&page=1&lat=35.16&lng=129.12": page(
        [place("1")],
        true,
      ),
    });
    vi.stubGlobal("fetch", fetch);

    await expect(
      createApiPlaceSearch(() => "jwt").searchPlaces("a", 1, {
        lat: 35.16,
        lng: 129.12,
      }),
    ).resolves.toEqual({ places: [place("1")], isEnd: true });
  });

  it("좌표로 주소를 찾는다", async () => {
    const { fetch, calls } = fakeFetch({
      "GET /api/places/address?lat=37.5666805&lng=126.9784147": {
        status: 200,
        body: { address: "서울 중구 태평로1가 31", roadAddress: null },
      },
    });
    vi.stubGlobal("fetch", fetch);
    const search = createApiPlaceSearch(() => "jwt-1");

    await expect(
      search.addressAt({ lat: 37.5666805, lng: 126.9784147 }),
    ).resolves.toEqual({
      address: "서울 중구 태평로1가 31",
      roadAddress: null,
    });
    expect(calls[0]?.headers).toMatchObject({ Authorization: "Bearer jwt-1" });
  });

  it("토큰은 부를 때마다 새로 읽는다", async () => {
    const { fetch, calls } = fakeFetch({
      "GET /api/places/search?query=a&page=1": page([], true),
    });
    vi.stubGlobal("fetch", fetch);
    let token = "old";
    const search = createApiPlaceSearch(() => token);

    await search.searchPlaces("a", 1);
    token = "new";
    await search.searchPlaces("a", 1);

    expect(calls.map((call) => call.headers.Authorization)).toEqual([
      "Bearer old",
      "Bearer new",
    ]);
  });

  it("카카오가 답하지 않으면 KAKAO_UNAVAILABLE을 던지고 안내 문구가 따로 있다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        "GET /api/places/search?query=a&page=1": problem(
          502,
          "KAKAO_UNAVAILABLE",
        ),
      }).fetch,
    );
    const error = await createApiPlaceSearch(() => "jwt")
      .searchPlaces("a", 1)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 502, code: "KAKAO_UNAVAILABLE" });
    expect(errorMessage(error)).toBe(
      "지금은 장소를 찾을 수 없어요. 잠시 뒤 다시 시도해 주세요.",
    );
  });
});

describe("normalizePlaceQuery", () => {
  it("앞뒤 공백을 지우고, 비면 null이다", () => {
    expect(normalizePlaceQuery("  해운대 맛집 ")).toBe("해운대 맛집");
    expect(normalizePlaceQuery(" \n\t ")).toBeNull();
    expect(normalizePlaceQuery("")).toBeNull();
  });

  it("100자에서 자르고 잘린 끝의 공백도 지운다", () => {
    expect(normalizePlaceQuery("가".repeat(101))).toBe("가".repeat(100));
    expect(normalizePlaceQuery(`${"가".repeat(99)} 나`)).toBe("가".repeat(99));
    expect(normalizePlaceQuery("가".repeat(100))).toHaveLength(
      PLACE_QUERY_MAX_LENGTH,
    );
  });

  it("두 칸짜리 글자의 반쪽을 남기지 않는다", () => {
    expect(normalizePlaceQuery(`${"가".repeat(99)}😀`)).toBe("가".repeat(99));
  });
});
