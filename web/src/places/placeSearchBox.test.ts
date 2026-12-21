import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { fakeFetch, problem } from "../test/helpers";
import { createApiPlaceSearch } from "./placeSearch";
import { createTripArea } from "./tripArea";
import { createPlaceSearchBox, IDLE_SEARCH_STATE } from "./placeSearchBox";
import {
  controlledSearch,
  page,
  place,
  searchRoute,
  settle,
} from "./testPlaces";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("누를 때만 찾는 검색어(결정 0096)", () => {
  const manual = (query: string) => /\p{Script=Hangul}/u.test(query);

  it("치는 동안 찾지 않고 ready에 둔다. 검색을 누르면 기다리지 않고 바로 찾는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search, { manual });

    box.setInput("도톤");
    box.setInput("도톤보리 ");
    vi.advanceTimersByTime(1000);
    expect(search.calls).toHaveLength(0);
    expect(box.getState()).toEqual({
      ...IDLE_SEARCH_STATE,
      status: "ready",
      query: "도톤보리",
    });

    box.submit();
    expect(search.calls.map((c) => [c.query, c.page])).toEqual([
      ["도톤보리", 1],
    ]);
    box.submit();
    search.calls[0]?.resolve({ places: [place("1")], isEnd: true });
    await settle();
    box.submit();
    box.setInput("도톤보리  ");
    expect(search.calls).toHaveLength(1);
    expect(box.getState()).toMatchObject({
      status: "done",
      query: "도톤보리",
      places: [place("1")],
    });
  });

  it("찾은 뒤 다른 한국어를 치면 결과를 비우고 ready다. 늦게 온 앞 응답은 버린다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search, { manual });

    box.setInput("도쿄");
    box.submit();
    box.setInput("도쿄 타워");
    search.calls[0]?.resolve({ places: [place("1")], isEnd: true });
    await settle();
    expect(box.getState()).toEqual({
      ...IDLE_SEARCH_STATE,
      status: "ready",
      query: "도쿄 타워",
    });
  });

  it("다른 말은 치는 대로 찾는다. Enter를 누르면 기다리지 않고 바로 찾는다", () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search, { manual });

    box.setInput("Dotonbori");
    vi.advanceTimersByTime(300);
    expect(search.calls.map((c) => c.query)).toEqual(["Dotonbori"]);

    box.setInput("Osaka");
    box.submit();
    expect(search.calls.map((c) => c.query)).toEqual(["Dotonbori", "Osaka"]);
    vi.advanceTimersByTime(300);
    expect(search.calls).toHaveLength(2);
  });

  it("입력이 비었으면 눌러도 찾지 않는다. 실패한 검색은 다시 누르면 다시 찾는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search, { manual });

    box.submit();
    box.setInput("   ");
    box.submit();
    expect(search.calls).toHaveLength(0);

    box.setInput("에펠탑");
    box.submit();
    search.calls[0]?.reject(new Error("busy"));
    await settle();
    expect(box.getState().status).toBe("error");
    box.submit();
    expect(search.calls).toHaveLength(2);
  });
});

describe("createPlaceSearchBox", () => {
  it("입력이 멈추고 300ms 뒤에 마지막 검색어로 한 번만 찾는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);

    box.setInput("부");
    vi.advanceTimersByTime(200);
    box.setInput("부산");
    vi.advanceTimersByTime(299);
    expect(search.calls).toHaveLength(0);
    expect(box.getState()).toBe(IDLE_SEARCH_STATE);

    vi.advanceTimersByTime(1);
    expect(search.calls.map((c) => [c.query, c.page])).toEqual([["부산", 1]]);
    expect(box.getState()).toMatchObject({
      status: "loading",
      query: "부산",
      places: [],
    });

    search.calls[0]?.resolve({
      places: [place("1"), place("2")],
      isEnd: false,
    });
    await settle();
    expect(box.getState()).toEqual({
      status: "done",
      query: "부산",
      pinQuery: "부산",
      area: null,
      places: [place("1"), place("2")],
      page: 1,
      isEnd: false,
      error: null,
    });
  });

  it("늦게 온 앞 검색의 응답은 새 결과를 덮지 않는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);

    box.setInput("부산");
    vi.advanceTimersByTime(300);
    box.setInput("제주");
    vi.advanceTimersByTime(300);
    expect(search.calls.map((c) => c.query)).toEqual(["부산", "제주"]);

    search.calls[1]?.resolve({ places: [place("jeju")], isEnd: true });
    await settle();
    search.calls[0]?.resolve({ places: [place("busan")], isEnd: true });
    await settle();

    expect(box.getState()).toMatchObject({
      status: "done",
      query: "제주",
      places: [place("jeju")],
    });
  });

  it("늦게 온 앞 검색의 실패도 새 검색을 오류로 바꾸지 않는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);

    box.setInput("부산");
    vi.advanceTimersByTime(300);
    box.setInput("제주");
    vi.advanceTimersByTime(300);
    search.calls[0]?.reject(new ApiError(502, "KAKAO_UNAVAILABLE", null));
    await settle();

    expect(box.getState()).toMatchObject({ status: "loading", query: "제주" });
  });

  it("입력이 비면 바로 결과를 비우고, 기다리던 검색과 진행 중인 응답을 버린다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    box.setInput("부산");
    vi.advanceTimersByTime(300);
    search.calls[0]?.resolve({ places: [place("1")], isEnd: true });
    await settle();

    box.setInput("제주");
    vi.advanceTimersByTime(300);
    box.setInput("   ");
    expect(box.getState()).toBe(IDLE_SEARCH_STATE);
    search.calls[1]?.resolve({ places: [place("jeju")], isEnd: true });
    await settle();
    expect(box.getState()).toBe(IDLE_SEARCH_STATE);

    box.setInput("우도");
    box.setInput("");
    vi.advanceTimersByTime(1000);
    expect(search.calls).toHaveLength(2);
  });

  it("같은 검색어면 다시 찾지 않는다. 지우다 되돌아와도 그렇다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    box.setInput("부산");
    vi.advanceTimersByTime(300);
    search.calls[0]?.resolve({ places: [place("1")], isEnd: true });
    await settle();

    box.setInput("부산 ");
    vi.advanceTimersByTime(300);
    box.setInput("부산역");
    vi.advanceTimersByTime(100);
    box.setInput("부산");
    vi.advanceTimersByTime(1000);

    expect(search.calls).toHaveLength(1);
    expect(box.getState()).toMatchObject({ status: "done", query: "부산" });
  });

  it("다음 쪽을 이어 붙이고 같은 장소는 한 번만 둔다. 3쪽이 끝이다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    box.setInput("부산");
    vi.advanceTimersByTime(300);
    search.calls[0]?.resolve({
      places: [place("1"), place("2")],
      isEnd: false,
    });
    await settle();

    box.loadMore();
    box.loadMore();
    expect(search.calls.map((c) => [c.query, c.page])).toEqual([
      ["부산", 1],
      ["부산", 2],
    ]);
    expect(box.getState()).toMatchObject({ status: "loading", page: 1 });
    expect(box.getState().places).toHaveLength(2);
    search.calls[1]?.resolve({
      places: [place("2"), place("3")],
      isEnd: false,
    });
    await settle();
    expect(box.getState()).toMatchObject({ status: "done", page: 2 });
    expect(box.getState().places.map((p) => p.placeId)).toEqual([
      "1",
      "2",
      "3",
    ]);

    box.loadMore();
    search.calls[2]?.resolve({ places: [place("4")], isEnd: false });
    await settle();
    expect(box.getState()).toMatchObject({ page: 3, isEnd: true });

    box.loadMore();
    expect(search.calls).toHaveLength(3);
  });

  it("실패하면 error 상태이고, 다시 시도하면 실패한 쪽을 다시 부른다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    box.setInput("부산");
    vi.advanceTimersByTime(300);
    const failure = new ApiError(502, "KAKAO_UNAVAILABLE", null);
    search.calls[0]?.reject(failure);
    await settle();
    expect(box.getState()).toMatchObject({
      status: "error",
      query: "부산",
      page: 0,
      error: failure,
    });

    box.retry();
    expect(search.calls.map((c) => [c.query, c.page])).toEqual([
      ["부산", 1],
      ["부산", 1],
    ]);
    search.calls[1]?.resolve({ places: [place("1")], isEnd: false });
    await settle();

    box.loadMore();
    search.calls[2]?.reject(failure);
    await settle();
    expect(box.getState()).toMatchObject({ status: "error", page: 1 });
    expect(box.getState().places).toEqual([place("1")]);

    box.retry();
    expect(search.calls[3]).toMatchObject({ query: "부산", page: 2 });
  });

  it("실패한 검색어를 다시 치면 다시 찾는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    box.setInput("부산");
    vi.advanceTimersByTime(300);
    search.calls[0]?.reject(new Error("x"));
    await settle();

    box.setInput("부산 ");
    vi.advanceTimersByTime(300);
    expect(search.calls).toHaveLength(2);
  });

  it("상태가 바뀌면 구독자를 부르고, 닫으면 더 부르지 않는다", async () => {
    const search = controlledSearch();
    const box = createPlaceSearchBox(search);
    const listener = vi.fn();
    const unsubscribe = box.subscribe(listener);

    box.setInput("부산");
    vi.advanceTimersByTime(300);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    search.calls[0]?.resolve({ places: [], isEnd: true });
    await settle();
    expect(listener).toHaveBeenCalledTimes(1);

    const other = vi.fn();
    box.subscribe(other);
    box.setInput("제주");
    box.dispose();
    vi.advanceTimersByTime(1000);
    expect(search.calls).toHaveLength(1);
    expect(other).not.toHaveBeenCalled();
  });

  it("API 어댑터와 함께 쓰면 참여자 토큰으로 한 번 부른다", async () => {
    const { fetch, calls } = fakeFetch({
      [searchRoute("해운대", 1)]: page([place("1")], true),
    });
    vi.stubGlobal("fetch", fetch);
    const box = createPlaceSearchBox(
      createTripArea(
        createApiPlaceSearch(() => "jwt"),
        "",
      ),
    );

    box.setInput("해운대");
    await vi.advanceTimersByTimeAsync(300);
    await vi.waitFor(() => expect(box.getState().status).toBe("done"));

    expect(box.getState().places).toEqual([place("1")]);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.headers).toMatchObject({ Authorization: "Bearer jwt" });
  });

  it("API가 KAKAO_UNAVAILABLE이면 error 상태다", async () => {
    vi.stubGlobal(
      "fetch",
      fakeFetch({
        [searchRoute("해운대", 1)]: problem(502, "KAKAO_UNAVAILABLE"),
      }).fetch,
    );
    const box = createPlaceSearchBox(
      createTripArea(
        createApiPlaceSearch(() => "jwt"),
        "",
      ),
    );

    box.setInput("해운대");
    await vi.advanceTimersByTimeAsync(300);
    await vi.waitFor(() => expect(box.getState().status).toBe("error"));
    expect(box.getState().error).toMatchObject({ code: "KAKAO_UNAVAILABLE" });
  });
});
