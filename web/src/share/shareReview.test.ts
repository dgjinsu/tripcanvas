import { describe, expect, it, vi } from "vitest";
import type { PastedCandidate, Place } from "../api/endpoints";
import { place, settle } from "../places/testPlaces";
import type { SharedContent } from "./sharedText";
import { createShareReview } from "./shareReview";

const URL = "https://example.com/1";

function link(fields: Partial<PastedCandidate> = {}): PastedCandidate {
  return {
    kind: "LINK",
    line: URL,
    name: null,
    url: URL,
    kakaoPlaceId: null,
    status: "OK",
    title: null,
    description: null,
    imageUrl: null,
    ...fields,
  };
}

function setup(
  shared: Partial<SharedContent>,
  candidate: PastedCandidate | Error,
  results: Record<string, Place[]> = {},
) {
  const preview = vi.fn((access: { tripId: string }, text: string) => {
    void access;
    void text;
    return candidate instanceof Error
      ? Promise.reject(candidate)
      : Promise.resolve([candidate]);
  });
  const searchPlaces = vi.fn((query: string) =>
    Promise.resolve({ places: results[query] ?? [], isEnd: true }),
  );
  const session = createShareReview(
    { link: URL, name: null, fromMapApp: false, ...shared },
    { preview, createSearch: () => ({ searchPlaces }) },
  );
  return {
    ...session,
    preview,
    queries: () => searchPlaces.mock.calls.map(([query]) => query),
    row: () => session.review.getState().rows[0],
  };
}

const A = { tripId: "a", token: "ta" };
const B = { tripId: "b", token: "tb" };

describe("createShareReview", () => {
  it("여행을 고르기 전에는 아무것도 부르지 않는다", () => {
    expect(setup({}, link()).preview).not.toHaveBeenCalled();
  });

  it("링크만 보내고 제목으로 장소를 찾는다", async () => {
    const t = setup({ name: "딴 이름" }, link({ title: "자갈치시장" }), {
      자갈치시장: [place("1")],
    });
    t.use(A);
    await settle();
    expect(t.preview).toHaveBeenCalledExactlyOnceWith(A, URL);
    expect(t.queries()).toEqual(["자갈치시장"]);
    expect(t.row()?.chosen?.placeId).toBe("1");
  });

  it("여행을 바꿔도 링크를 다시 읽지 않고 고친 것을 지킨다", async () => {
    const t = setup({}, link());
    t.use(A);
    await settle();
    t.review.setQuery(t.row()?.key ?? "", "내가 적은 이름");
    t.use(B);
    await settle();
    expect(t.preview).toHaveBeenCalledTimes(1);
    expect(t.row()?.query).toBe("내가 적은 이름");
  });

  it("이름을 못 읽은 링크는 공유 글의 이름을 채우기만 한다", async () => {
    const t = setup({ name: "이 집 좋아 보여" }, link({ status: "FAILED" }));
    t.use(A);
    await settle();
    expect(t.row()?.query).toBe("이 집 좋아 보여");
    expect(t.queries()).toEqual([]);
  });

  it("지도 앱의 글은 페이지 제목 대신 그 이름으로 찾는다", async () => {
    const t = setup(
      { name: "자갈치시장", fromMapApp: true },
      link({ title: "네이버 지도" }),
      { 자갈치시장: [place("1")], "네이버 지도": [place("9")] },
    );
    t.use(A);
    await settle();
    expect(t.row()?.searched).toBe("자갈치시장");
    expect(t.row()?.chosen?.placeId).toBe("1");
  });

  it("카카오맵 링크는 이름을 채우고 사람이 찾기를 누른다", async () => {
    const t = setup(
      { name: "자갈치시장", fromMapApp: true },
      link({ kind: "KAKAO_MAP", status: null, kakaoPlaceId: "1" }),
    );
    t.use(A);
    await settle();
    expect(t.row()?.query).toBe("자갈치시장");
    expect(t.queries()).toEqual([]);
  });

  it("실패하면 같은 토큰으로는 스스로 다시 읽지 않는다", async () => {
    const t = setup({}, new Error("실패"));
    t.use(A);
    await settle();
    t.use(A);
    await settle();
    expect(t.preview).toHaveBeenCalledTimes(1);
    t.retry();
    await settle();
    expect(t.preview).toHaveBeenCalledTimes(2);
    // 다른 여행을 고르거나 토큰을 새로 받으면 다시 읽는다.
    t.use(B);
    await settle();
    expect(t.preview).toHaveBeenCalledTimes(3);
  });
});
