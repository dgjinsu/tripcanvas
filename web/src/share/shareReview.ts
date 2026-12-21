import type { PastedCandidate } from "../api/endpoints";
import type { PlaceSearch } from "../places/placeSearch";
import { createTripArea, type TripArea } from "../places/tripArea";
import { createWorldArea } from "../places/worldArea";
import { DOMESTIC } from "../trip/countries";
import {
  createPasteReview,
  type PasteReview,
  type PasteRow,
} from "../tripMap/pasteReview";
import { previewText, type SharedContent } from "./sharedText";

// 공유받은 링크 하나를 붙여넣기의 확인 흐름(pasteReview)으로 확인한다(결정 0039).
// 링크는 한 번만 읽는다. 여행을 바꿔 골라도 적어 둔 이름과 카테고리를 지킨다.
// 지역이 달라지면 다시 찾고, 사람이 고른 장소와 하나뿐인 결과만 지킨다(결정 0040).

export interface ShareAccess {
  tripId: string;
  token: string;
  /** 여행 지역. 이 지역에서 가까운 장소를 먼저 찾는다(결정 0040) */
  region: string;
  /** 여행 나라. KR이 아니면 해외 장소 검색으로 찾는다(결정 0088) */
  country: string;
}

export interface ShareReview {
  review: PasteReview;
  /** 고른 여행의 토큰을 쓴다. 처음 고르면 링크를 읽기 시작한다 */
  use: (access: ShareAccess) => void;
  /** 링크 읽기가 실패했을 때 다시 읽는다 */
  retry: () => void;
}

export interface ShareReviewDeps {
  preview: (access: ShareAccess, text: string) => Promise<PastedCandidate[]>;
  /** 토큰과 나라는 부를 때마다 읽는다. 나라가 KR이 아니면 해외 장소 검색이다 */
  createSearch: (
    getToken: () => string,
    getCountry: () => string,
  ) => Pick<PlaceSearch, "searchPlaces">;
}

/**
 * 링크에서 이름을 읽지 못했을 때 공유 글의 이름을 어떻게 쓸지.
 * prefill: 입력칸에 채우기만 하고 찾기는 사람이 누른다. 글의 첫 줄이 이름이 아닐 수 있다.
 * search: 지도 앱이 보낸 글이라 이름이 확실하다. 바로 찾는다.
 */
export function nameHint(
  row: PasteRow,
  shared: SharedContent,
): "prefill" | "search" | null {
  if (shared.name === null || shared.link === null) {
    return null;
  }
  // 카카오맵 링크는 사람이 이름을 확인하고 찾는다(결정 0024).
  if (row.candidate.kind === "KAKAO_MAP") {
    return "prefill";
  }
  if (shared.fromMapApp) {
    return "search";
  }
  return row.query.trim() === "" ? "prefill" : null;
}

export function createShareReview(
  shared: SharedContent,
  deps: ShareReviewDeps,
): ShareReview {
  let access: ShareAccess | null = null;
  const current = (): ShareAccess => {
    if (access === null) {
      throw new Error("여행을 고르기 전에 불렀다");
    }
    return access;
  };
  const country = () => access?.country ?? DOMESTIC;
  const search = deps.createSearch(() => current().token, country);
  // 여행을 고르면 그 지역으로 바꾼다. 지역의 좌표는 메모리에만 있다(결정 0007).
  // 나라마다 지역 하나를 둔다. 해외는 핀에 검색어를 남기지 않는 지역이다(결정 0088).
  const areas = new Map<string, TripArea>();
  const areaOf = (code: string): TripArea => {
    let area = areas.get(code);
    if (area === undefined) {
      area =
        code === DOMESTIC
          ? createTripArea(search, "")
          : createWorldArea(search, "", code);
      areas.set(code, area);
    }
    return area;
  };
  const review = createPasteReview({
    preview: (text) => deps.preview(current(), text),
    search,
    nearby: {
      searchPlaces: (query, page, started) =>
        areaOf(country()).searchPlaces(query, page, started),
    },
    kakaoLinks: () => country() === DOMESTIC,
  });

  /**
   * 여행을 바꿔 지역이 달라지면 다시 찾는다. 앞 여행의 지역에서 고른 같은 이름의 장소가 남지 않게 한다.
   * 사람이 고른 장소와 하나뿐인 결과는 지킨다. 나라가 바뀌면 검색이 달라서 모두 다시 찾는다.
   */
  function searchAgain(countryChanged: boolean): void {
    const row = review.getState().rows[0];
    // 나라가 바뀌면 고른 장소도 버린다. 카카오 장소는 해외 지도에 둘 수 없다(결정 0088).
    if (
      row !== undefined &&
      row.find.type !== "needsQuery" &&
      (countryChanged || row.chosen === null || row.byName)
    ) {
      review.search(row.key);
    }
  }

  let hinted = false;
  review.subscribe(() => {
    const { phase, rows } = review.getState();
    const row = rows[0];
    const { name } = shared;
    if (phase !== "review" || hinted || row === undefined) {
      return;
    }
    hinted = true;
    const hint = nameHint(row, shared);
    if (hint === null || name === null) {
      return;
    }
    // pasteReview가 첫 찾기를 시작한 뒤에 덮는다. 나중 찾기의 결과만 남는다.
    queueMicrotask(() => {
      review.setQuery(row.key, name);
      if (hint === "search") {
        review.search(row.key);
      }
    });
  });

  return {
    review,
    use(next) {
      const changed = access?.token !== next.token;
      const countryChanged = access !== null && access.country !== next.country;
      const moved =
        countryChanged || (access !== null && access.region !== next.region);
      access = next;
      areaOf(next.country).setRegion(next.region);
      const { phase, error } = review.getState();
      // 실패한 뒤에는 토큰이 바뀌었을 때만 스스로 다시 읽는다.
      if (phase === "input" && (error === null || changed)) {
        review.submit(previewText(shared));
      } else if (moved && phase === "review") {
        searchAgain(countryChanged);
      }
    },
    retry() {
      if (access !== null) {
        review.submit(previewText(shared));
      }
    },
  };
}
