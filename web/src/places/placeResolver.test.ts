import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { fakeFetch, problem } from "../test/helpers";
import { createPlaceResolver } from "./placeResolver";
import { createApiPlaceSearch } from "./placeSearch";
import {
  controlledSearch,
  page,
  place,
  searchRoute,
  searchUrl,
  settle,
} from "./testPlaces";

afterEach(() => {
  vi.unstubAllGlobals();
});

function apiResolver(routes: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(routes);
  vi.stubGlobal("fetch", fake.fetch);
  const resolver = createPlaceResolver(
    createApiPlaceSearch(() => "jwt"),
    {
      concurrency: 4,
    },
  );
  return { resolver, calls: fake.calls };
}

describe("createPlaceResolver", () => {
  it("1쪽부터 차례로 찾아 같은 장소 id를 돌려주고, 찾으면 멈춘다", async () => {
    const target = place("target", "해운대 암소갈비집");
    const { resolver, calls } = apiResolver({
      [searchRoute("해운대 갈비", 1)]: page([place("a"), place("b")], false),
      [searchRoute("해운대 갈비", 2)]: page([place("c"), target], false),
      [searchRoute("해운대 갈비", 3)]: page([place("d")], true),
    });

    await expect(
      resolver.resolveKakaoPin({ placeId: "target", query: "해운대 갈비" }),
    ).resolves.toEqual(target);

    expect(calls.map((call) => call.url)).toEqual([
      searchUrl("해운대 갈비", 1),
      searchUrl("해운대 갈비", 2),
    ]);
    expect(calls[0]?.headers).toMatchObject({ Authorization: "Bearer jwt" });
    expect(resolver.peek("target")).toEqual(target);
  });

  it("마지막 쪽(isEnd)이면 더 찾지 않고 null이다", async () => {
    const { resolver, calls } = apiResolver({
      [searchRoute("우도", 1)]: page([place("a")], true),
    });

    await expect(
      resolver.resolveKakaoPin({ placeId: "gone", query: "우도" }),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("3쪽까지 없으면 null이고 4쪽은 부르지 않는다", async () => {
    const { resolver, calls } = apiResolver({
      [searchRoute("카페", 1)]: page([place("a")], false),
      [searchRoute("카페", 2)]: page([place("b")], false),
      [searchRoute("카페", 3)]: page([place("c")], false),
    });

    await expect(
      resolver.resolveKakaoPin({ placeId: "gone", query: "카페" }),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(3);
  });

  it("찾은 장소는 다시 부르지 않는다", async () => {
    const { resolver, calls } = apiResolver({
      [searchRoute("부산", 1)]: page([place("1")], true),
    });

    const first = await resolver.resolveKakaoPin({
      placeId: "1",
      query: "부산",
    });
    const second = await resolver.resolveKakaoPin({
      placeId: "1",
      query: "부산",
    });

    expect(second).toBe(first);
    expect(calls).toHaveLength(1);
  });

  it("같은 검색어는 한 번만 부르고, 진행 중인 요청을 나눠 쓴다", async () => {
    const { resolver, calls } = apiResolver({
      [searchRoute("부산 맛집", 1)]: page(
        [place("1"), place("2"), place("3")],
        false,
      ),
      [searchRoute("부산 맛집", 2)]: page([place("4")], true),
    });

    const found = await Promise.all([
      resolver.resolveKakaoPin({ placeId: "1", query: "부산 맛집" }),
      resolver.resolveKakaoPin({ placeId: "3", query: "부산 맛집" }),
      resolver.resolveKakaoPin({ placeId: "4", query: " 부산 맛집 " }),
      resolver.resolveKakaoPin({ placeId: "없음", query: "부산 맛집" }),
    ]);

    expect(found).toEqual([place("1"), place("3"), place("4"), null]);
    expect(calls.map((call) => call.url)).toEqual([
      searchUrl("부산 맛집", 1),
      searchUrl("부산 맛집", 2),
    ]);

    // 못 찾은 핀을 다시 찾아도 같은 검색어라 부르지 않는다.
    await expect(
      resolver.resolveKakaoPin({ placeId: "없음", query: "부산 맛집" }),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("remember로 넣은 장소는 부르지 않고 돌려준다", async () => {
    const { resolver, calls } = apiResolver({});
    const picked = place("new", "방금 고른 곳");

    resolver.remember(picked);

    await expect(
      resolver.resolveKakaoPin({ placeId: "new", query: "방금" }),
    ).resolves.toBe(picked);
    expect(resolver.peek("new")).toBe(picked);
    expect(calls).toHaveLength(0);
  });

  it("실패하면 던지고 기억하지 않는다. 다시 부르면 다시 찾는다", async () => {
    const routes: Parameters<typeof fakeFetch>[0] = {
      [searchRoute("제주", 1)]: page([place("a")], false),
      [searchRoute("제주", 2)]: problem(502, "KAKAO_UNAVAILABLE"),
    };
    const { resolver, calls } = apiResolver(routes);

    const error = await resolver
      .resolveKakaoPin({ placeId: "b", query: "제주" })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: "KAKAO_UNAVAILABLE" });
    expect(resolver.peek("b")).toBeUndefined();

    routes[searchRoute("제주", 2)] = page([place("b")], true);
    await expect(
      resolver.resolveKakaoPin({ placeId: "b", query: "제주" }),
    ).resolves.toEqual(place("b"));
    // 성공한 1쪽은 다시 부르지 않고, 실패한 2쪽만 다시 부른다.
    expect(calls.map((call) => call.url)).toEqual([
      searchUrl("제주", 1),
      searchUrl("제주", 2),
      searchUrl("제주", 2),
    ]);
  });

  it("빈 검색어나 빈 장소 id는 부르지 않고 null이다", async () => {
    const { resolver, calls } = apiResolver({});

    await expect(
      resolver.resolveKakaoPin({ placeId: "1", query: "   " }),
    ).resolves.toBeNull();
    await expect(
      resolver.resolveKakaoPin({ placeId: "", query: "부산" }),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("동시에 4개까지만 부르고, 하나가 끝나면 다음을 부른다", async () => {
    const search = controlledSearch();
    const resolver = createPlaceResolver(search, { concurrency: 4 });

    const results = ["q1", "q2", "q3", "q4", "q5", "q6"].map((query) =>
      resolver.resolveKakaoPin({ placeId: `${query}-id`, query }),
    );
    await settle();
    expect(search.calls.map((call) => call.query)).toEqual([
      "q1",
      "q2",
      "q3",
      "q4",
    ]);

    search.calls[1]?.resolve({ places: [place("q2-id")], isEnd: true });
    await settle();
    expect(search.calls.map((call) => call.query)).toEqual([
      "q1",
      "q2",
      "q3",
      "q4",
      "q5",
    ]);

    // 실패해도 자리를 비운다.
    search.calls[0]?.reject(new Error("x"));
    await settle();
    expect(search.calls).toHaveLength(6);

    for (const call of search.calls.slice(2)) {
      call.resolve({ places: [place(`${call.query}-id`)], isEnd: true });
    }
    const settled = await Promise.allSettled(results);
    expect(settled.map((result) => result.status)).toEqual([
      "rejected",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
      "fulfilled",
    ]);
    expect(search.maxInFlight).toBe(4);
    expect(search.inFlight).toBe(0);
  });

  it("한 핀의 다음 쪽도 같은 줄에 서서 정한 수를 넘지 않는다", async () => {
    const search = controlledSearch();
    const resolver = createPlaceResolver(search, { concurrency: 2 });

    const a = resolver.resolveKakaoPin({ placeId: "x", query: "a" });
    const b = resolver.resolveKakaoPin({ placeId: "y", query: "b" });
    const c = resolver.resolveKakaoPin({ placeId: "z", query: "c" });
    await settle();
    expect(search.calls.map((call) => call.query)).toEqual(["a", "b"]);

    // a의 1쪽이 끝나면 기다리던 c가 먼저 들어가고, a의 2쪽은 그 뒤에 선다.
    search.calls[0]?.resolve({ places: [], isEnd: false });
    await settle();
    expect(search.calls.map((call) => [call.query, call.page])).toEqual([
      ["a", 1],
      ["b", 1],
      ["c", 1],
    ]);
    expect(search.inFlight).toBe(2);

    search.calls[1]?.resolve({ places: [place("y")], isEnd: true });
    await settle();
    expect(search.calls[3]).toMatchObject({ query: "a", page: 2 });

    search.calls[2]?.resolve({ places: [place("z")], isEnd: true });
    search.calls[3]?.resolve({ places: [place("x")], isEnd: true });
    await expect(Promise.all([a, b, c])).resolves.toEqual([
      place("x"),
      place("y"),
      place("z"),
    ]);
    expect(search.maxInFlight).toBe(2);
  });
});
