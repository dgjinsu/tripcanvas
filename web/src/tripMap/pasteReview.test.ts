import { describe, expect, it, vi } from "vitest";
import type { PastedCandidate, Place } from "../api/endpoints";
import { place } from "../places/testPlaces";
import {
  createPasteReview,
  isPasteDone,
  isRowReady,
  NO_PLACES_FOUND,
  rowToPin,
  titleQuery,
  type PasteReviewDeps,
} from "./pasteReview";

function candidate(fields: Partial<PastedCandidate>): PastedCandidate {
  return {
    kind: "NAME",
    line: "",
    name: null,
    url: null,
    kakaoPlaceId: null,
    status: null,
    title: null,
    description: null,
    imageUrl: null,
    ...fields,
  };
}

const NAME_ONE = candidate({ line: "- 자갈치시장", name: "자갈치시장" });
const NAME_MANY = candidate({ line: "국밥", name: "국밥" });
const NAME_NONE = candidate({ line: "없는 곳", name: "없는 곳" });
const LINK_OK = candidate({
  kind: "LINK",
  line: "https://blog.example.com/1",
  url: "https://blog.example.com/1",
  status: "OK",
  title: "흰여울문화마을",
  imageUrl: "https://img.example.com/1.jpg",
});
const LINK_FAILED = candidate({
  kind: "LINK",
  line: "https://slow.example.com/",
  url: "https://slow.example.com/",
  status: "FAILED",
});
const KAKAO = candidate({
  kind: "KAKAO_MAP",
  line: "https://place.map.kakao.com/999",
  url: "https://place.map.kakao.com/999",
  kakaoPlaceId: "999",
});

const RESULTS: Record<string, Place[]> = {
  자갈치시장: [place("1", "자갈치시장")],
  국밥: [place("2", "국밥 A"), place("3", "국밥 B")],
  "없는 곳": [],
  흰여울문화마을: [place("4", "흰여울문화마을")],
  할매국밥: [place("5", "할매국밥")],
};

function setup(
  candidates: PastedCandidate[],
  overrides: Partial<PasteReviewDeps> = {},
) {
  const preview = vi.fn(() => Promise.resolve(candidates));
  const deps: PasteReviewDeps = {
    preview,
    search: {
      searchPlaces: vi.fn((query: string) =>
        Promise.resolve({ places: RESULTS[query] ?? [], isEnd: true }),
      ),
    },
    ...overrides,
  };
  const review = createPasteReview(deps);
  return { review, deps, preview };
}

/** 기다리는 약속을 모두 풀어 준다. */
async function settle(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    await Promise.resolve();
  }
}

function row(review: ReturnType<typeof createPasteReview>, index: number) {
  const found = review.getState().rows[index];
  if (!found) {
    throw new Error(`줄 ${index}이 없다`);
  }
  return found;
}

describe("붙여넣기 확인", () => {
  it("줄마다 찾아 하나면 고르고, 여럿이면 기다리고, 없으면 못 찾음이다", async () => {
    const { review } = setup([NAME_ONE, NAME_MANY, NAME_NONE, LINK_OK]);
    review.submit("아무 글");
    expect(review.getState().phase).toBe("loading");
    await settle();

    expect(review.getState().phase).toBe("review");
    expect(row(review, 0)).toMatchObject({
      searched: "자갈치시장",
      chosen: { placeId: "1" },
      include: true,
    });
    expect(row(review, 1).find).toMatchObject({ type: "found" });
    expect(row(review, 1)).toMatchObject({ chosen: null, include: false });
    expect(row(review, 2)).toMatchObject({
      find: { type: "none" },
      include: false,
    });
    // 링크는 읽은 제목으로 찾는다.
    expect(row(review, 3)).toMatchObject({
      query: "흰여울문화마을",
      chosen: { placeId: "4" },
    });

    review.choose(row(review, 1).key, "3");
    expect(row(review, 1)).toMatchObject({
      chosen: { placeId: "3" },
      include: true,
    });
  });

  it("링크를 못 읽었으면 이름을 적어야 찾는다", async () => {
    const { review, deps } = setup([LINK_FAILED]);
    review.submit("https://slow.example.com/");
    await settle();

    expect(row(review, 0).find).toEqual({ type: "needsQuery" });
    expect(deps.search.searchPlaces).not.toHaveBeenCalled();

    review.setQuery(row(review, 0).key, "  할매국밥 ");
    review.search(row(review, 0).key);
    await settle();
    expect(row(review, 0)).toMatchObject({
      searched: "할매국밥",
      chosen: { placeId: "5" },
    });
  });

  it("카카오맵 링크는 적은 이름으로 1~3쪽을 찾아 링크의 장소 id만 받는다", async () => {
    const pages: Record<string, { places: Place[]; isEnd: boolean }> = {
      "다른 장소:1": { places: [place("998")], isEnd: true },
      "카카오 장소:1": { places: [place("1"), place("2")], isEnd: false },
      "카카오 장소:2": { places: [place("999", "카카오 장소")], isEnd: true },
    };
    const searchPlaces = vi.fn((query: string, page: number) =>
      Promise.resolve(pages[`${query}:${page}`] ?? { places: [], isEnd: true }),
    );
    const { review } = setup([KAKAO], { search: { searchPlaces } });
    review.submit(KAKAO.line);
    await settle();
    expect(row(review, 0).find).toEqual({ type: "needsQuery" });

    review.setQuery(row(review, 0).key, "다른 장소");
    review.search(row(review, 0).key);
    await settle();
    expect(row(review, 0).find).toEqual({ type: "none" });

    review.setQuery(row(review, 0).key, "카카오 장소");
    review.search(row(review, 0).key);
    await settle();
    expect(searchPlaces).toHaveBeenLastCalledWith("카카오 장소", 2);
    expect(row(review, 0)).toMatchObject({
      chosen: { placeId: "999" },
      include: true,
    });
    expect(rowToPin(row(review, 0))).toEqual({
      kakao: { placeId: "999", query: "카카오 장소" },
      category: "other",
      sourceUrl: KAKAO.url,
    });
  });

  it("핀 입력에는 장소 id와 찾은 검색어, 원본 링크, 사진 주소만 들어간다", async () => {
    const { review } = setup([LINK_OK]);
    review.submit(LINK_OK.line);
    await settle();
    // 찾은 뒤 입력칸을 고쳐도 핀의 검색어는 결과를 찾은 말이다.
    review.setQuery(row(review, 0).key, "고친 글");
    review.setCategory(row(review, 0).key, "sight");

    expect(rowToPin(row(review, 0))).toEqual({
      kakao: { placeId: "4", query: "흰여울문화마을" },
      category: "sight",
      sourceUrl: LINK_OK.url,
      imageUrl: LINK_OK.imageUrl,
    });
  });

  it("지도에서 찍은 줄은 이름과 자리로 직접 핀이 된다", async () => {
    const { review } = setup([NAME_NONE]);
    review.submit("없는 곳");
    await settle();
    const key = row(review, 0).key;

    expect(review.placeAt({ lat: 1, lng: 2 })).toBe(false);
    review.startPlacing(key);
    expect(review.getState().placingKey).toBe(key);
    expect(review.placeAt({ lat: 35.1, lng: 129.1 })).toBe(true);

    expect(review.getState().placingKey).toBeNull();
    expect(row(review, 0)).toMatchObject({
      spot: { lat: 35.1, lng: 129.1 },
      include: true,
    });
    expect(rowToPin(row(review, 0))).toEqual({
      position: { lat: 35.1, lng: 129.1 },
      category: "other",
      name: "없는 곳",
    });
  });

  it("고르지 않은 줄은 체크할 수 없고 넣은 줄은 다시 넣지 않는다", async () => {
    const { review } = setup([NAME_ONE, NAME_MANY]);
    review.submit("글");
    await settle();

    review.setInclude(row(review, 1).key, true);
    expect(row(review, 1).include).toBe(false);

    review.markAdded(
      [row(review, 0).key],
      [{ status: "created", pinId: "p1" }],
    );
    expect(row(review, 0)).toMatchObject({
      result: { status: "created", pinId: "p1" },
      include: false,
    });
    expect(isRowReady(row(review, 0))).toBe(false);
    expect(rowToPin(row(review, 0))).toBeNull();
  });

  it("늦게 온 찾기 결과는 새 결과를 덮지 않는다", async () => {
    let first!: (places: Place[]) => void;
    const { review } = setup([NAME_MANY], {
      search: {
        searchPlaces: vi
          .fn()
          .mockImplementationOnce(
            () =>
              new Promise((resolve) => {
                first = (places) => resolve({ places, isEnd: true });
              }),
          )
          .mockImplementation(() =>
            Promise.resolve({ places: RESULTS["할매국밥"], isEnd: true }),
          ),
      },
    });
    review.submit("국밥");
    await settle();
    review.setQuery(row(review, 0).key, "할매국밥");
    review.search(row(review, 0).key);
    await settle();
    first(RESULTS["국밥"] ?? []);
    await settle();

    expect(row(review, 0)).toMatchObject({
      searched: "할매국밥",
      chosen: { placeId: "5" },
    });
  });

  it("찾기가 실패하면 다시 찾을 수 있다", async () => {
    const searchPlaces = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ places: RESULTS["자갈치시장"], isEnd: true });
    const { review } = setup([NAME_ONE], { search: { searchPlaces } });
    review.submit("자갈치시장");
    await settle();
    expect(row(review, 0).find).toMatchObject({ type: "error" });

    review.search(row(review, 0).key);
    await settle();
    expect(row(review, 0).chosen).toMatchObject({ placeId: "1" });
  });

  it("미리보기가 실패하면 입력으로 돌아가 오류를 둔다", async () => {
    const error = new Error("down");
    const { review } = setup([], { preview: () => Promise.reject(error) });
    review.submit("자갈치시장");
    await settle();
    expect(review.getState()).toMatchObject({ phase: "input", error });
  });

  it("보낼 수 없는 글은 보내지 않는다", () => {
    const { review, preview } = setup([]);
    review.submit("   ");
    review.submit("x".repeat(10_001));
    review.submit(Array.from({ length: 21 }, (_, i) => `장소 ${i}`).join("\n"));
    expect(preview).not.toHaveBeenCalled();
  });

  it("처음으로 돌아가면 받는 중인 응답을 버린다", async () => {
    const { review } = setup([NAME_ONE]);
    review.submit("자갈치시장");
    review.reset();
    await settle();
    expect(review.getState()).toMatchObject({ phase: "input", rows: [] });
  });
});

describe("AI로 장소 이름 뽑기(결정 0081)", () => {
  it("뽑은 이름을 이름 줄처럼 찾되, 하나만 나와도 체크하지 않는다", async () => {
    const extract = vi.fn(() => Promise.resolve(["자갈치시장", "국밥"]));
    const { review, preview } = setup([], { extract });
    review.submitExtract("민지: 자갈치시장 가고 국밥 먹자", "food");
    expect(review.getState()).toMatchObject({
      phase: "loading",
      source: "ai",
    });
    await settle();

    expect(extract).toHaveBeenCalledWith("민지: 자갈치시장 가고 국밥 먹자");
    expect(preview).not.toHaveBeenCalled();
    expect(review.getState()).toMatchObject({ phase: "review", source: "ai" });
    expect(row(review, 0)).toMatchObject({
      candidate: { kind: "NAME", name: "자갈치시장", line: "자갈치시장" },
      searched: "자갈치시장",
      chosen: { placeId: "1" },
      include: false,
      fromAi: true,
      category: "food",
    });
    expect(isRowReady(row(review, 0))).toBe(true);

    // 사람이 체크하거나 고른 줄만 넣는다.
    review.setInclude(row(review, 0).key, true);
    review.choose(row(review, 1).key, "2");
    expect(row(review, 0).include).toBe(true);
    expect(row(review, 1)).toMatchObject({
      chosen: { placeId: "2" },
      include: true,
    });
  });

  it("뽑은 이름이 없으면 입력으로 돌아가 알린다", async () => {
    const { review } = setup([], { extract: () => Promise.resolve([]) });
    review.submitExtract("오늘 날씨 좋다");
    await settle();
    expect(review.getState()).toMatchObject({
      phase: "input",
      source: "ai",
      error: NO_PLACES_FOUND,
      rows: [],
    });
  });

  it("뽑기가 실패하면 입력으로 돌아가 오류를 둔다", async () => {
    const error = new Error("quota");
    const { review } = setup([], { extract: () => Promise.reject(error) });
    review.submitExtract("자갈치시장");
    await settle();
    expect(review.getState()).toMatchObject({ phase: "input", error });
  });

  it("뽑기가 없거나 빈 글이면 보내지 않는다. 줄마다 붙여 넣기는 처음처럼 체크한다", async () => {
    const extract = vi.fn(() => Promise.resolve(["자갈치시장"]));
    setup([]).review.submitExtract("자갈치시장");
    const { review } = setup([NAME_ONE], { extract });
    review.submitExtract("  \n ");
    expect(extract).not.toHaveBeenCalled();

    review.submit("자갈치시장");
    await settle();
    expect(review.getState().source).toBe("paste");
    expect(row(review, 0)).toMatchObject({ include: true, fromAi: false });
  });
});

describe("할 일이 남지 않은 결과", () => {
  const none = () => false;

  it("모든 줄을 넣었거나 이미 있으면 끝났다. 못 찾은 줄이 있으면 아니다", async () => {
    const { review } = setup([NAME_ONE, LINK_OK]);
    expect(isPasteDone(review.getState(), none)).toBe(false);
    review.submit("글");
    expect(isPasteDone(review.getState(), none)).toBe(false);
    await vi.waitFor(() =>
      expect(review.getState().rows.map(isRowReady)).toEqual([true, true]),
    );
    expect(isPasteDone(review.getState(), none)).toBe(false);
    const [first, second] = review.getState().rows;
    review.markAdded([first!.key], [{ pinId: "p-1", status: "created" }]);
    expect(isPasteDone(review.getState(), none)).toBe(false);
    expect(
      isPasteDone(review.getState(), (id) => id === second?.chosen?.placeId),
    ).toBe(true);

    const missing = setup([NAME_NONE]).review;
    missing.submit("글");
    await vi.waitFor(() =>
      expect(missing.getState().rows[0]?.find.type).toBe("none"),
    );
    expect(isPasteDone(missing.getState(), () => true)).toBe(false);
  });
});

describe("여행 지역에서 가까운 장소 먼저(결정 0040)", () => {
  const area = { region: "부산", center: { lat: 35.16, lng: 129.16 } };
  const branch = place("10", "자갈치시장 회센터");
  const market = place("11", "자갈치시장");

  function nearbyWith(places: Place[]) {
    return {
      searchPlaces: vi.fn((query: string) =>
        Promise.resolve({
          places,
          isEnd: true,
          area,
          pinQuery: `부산 ${query}`,
        }),
      ),
    };
  }

  it("이름이 같은 곳이 하나면 바로 고르고 맨 앞에 둔다. 사람이 바꿀 수 있다", async () => {
    const { review, deps } = setup([NAME_ONE], {
      nearby: nearbyWith([branch, market]),
    });
    review.submit("자갈치시장");
    await settle();

    const key = row(review, 0).key;
    expect(deps.search.searchPlaces).not.toHaveBeenCalled();
    expect(row(review, 0)).toMatchObject({
      find: { type: "found", places: [market, branch] },
      chosen: market,
      byName: true,
      include: true,
    });
    expect(rowToPin(row(review, 0))).toMatchObject({
      kakao: { placeId: "11", query: "부산 자갈치시장" },
    });

    review.choose(key, "10");
    expect(row(review, 0)).toMatchObject({ chosen: branch, byName: false });
  });

  it("이름이 같은 곳이 없으면 가까운 순서로 보여 주고 사람이 고른다", async () => {
    const places = [branch, place("12", "신동아시장")];
    const { review } = setup([NAME_ONE], { nearby: nearbyWith(places) });
    review.submit("자갈치시장");
    await settle();
    expect(row(review, 0)).toMatchObject({
      find: { type: "found", places },
      chosen: null,
      byName: false,
      include: false,
    });
  });

  it("카카오맵 링크는 좌표 없이 먼저 찾고, 없으면 지역에서 가까운 순서로 찾는다", async () => {
    const linked = place("999", "동네 가게");
    const nearby = nearbyWith([linked]);
    const { review, deps } = setup([KAKAO], { nearby });
    review.submit(KAKAO.line);
    await settle();
    review.setQuery(row(review, 0).key, "동네 가게");
    review.search(row(review, 0).key);
    await settle();

    expect(deps.search.searchPlaces).toHaveBeenCalledWith("동네 가게", 1);
    expect(nearby.searchPlaces).toHaveBeenCalledTimes(1);
    expect(rowToPin(row(review, 0))).toMatchObject({
      kakao: { placeId: "999", query: "부산 동네 가게" },
    });
  });
});

describe("링크 제목에서 찾을 말", () => {
  it("구분자 뒤의 사이트 이름을 뗀다", () => {
    expect(titleQuery("감천문화마을 - 위키백과, 우리 모두의 백과사전")).toBe(
      "감천문화마을",
    );
    expect(titleQuery("해운대 할매국밥 : 네이버 블로그")).toBe(
      "해운대 할매국밥",
    );
    expect(titleQuery("광안리 숙소 | 여행 블로그")).toBe("광안리 숙소");
    expect(titleQuery("흰여울문화마을")).toBe("흰여울문화마을");
    expect(titleQuery("서면-전포 카페거리")).toBe("서면-전포 카페거리");
    expect(titleQuery("| 사이트")).toBe("| 사이트");
  });
});
