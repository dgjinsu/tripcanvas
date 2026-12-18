// 여행 지도 화면이 바깥에 맡기는 일을 한 묶음으로 모은다(결정 0068).
// 진짜 여행은 API 서버와 이 기기의 저장소를 쓴다. 견본 여행은 demo/demoServices.ts로 통째로 바꿔 끼운다.
import {
  extractPlaceNames,
  getPlaceExtractStatus,
  nearestStation,
  previewCandidates,
  travelTime,
  type NearestStation,
  type PastedCandidate,
  type PlaceExtractStatus,
} from "../api/endpoints";
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { LatLng } from "../geo/latLng";
import {
  createApiPlaceSearch,
  PLACE_SEARCH_ATTRIBUTION,
  type PlaceSearch,
} from "../places/placeSearch";
import type { FetchTravelTime } from "./travelTimeStore";

export interface TripServices {
  /** 장소 검색과 좌표의 주소 */
  search: PlaceSearch;
  /** 검색 결과 아래에 적는 글. 어디서 찾은 장소인지 알린다 */
  searchSource: string;
  nearestStation: (latlng: LatLng) => Promise<NearestStation>;
  /** 붙여 넣은 글을 후보로 나눈다. null이면 붙여넣기 자리에 쓸 수 없다고 알린다 */
  preview: ((text: string) => Promise<PastedCandidate[]>) | null;
  /** 글에서 AI로 장소 이름 뽑기(결정 0081). null이면 단추를 그리지 않는다 */
  extract: {
    status: () => Promise<PlaceExtractStatus>;
    names: (text: string) => Promise<string[]>;
  } | null;
  /** 구간 이동 시간. null이면 `이동 시간 보기`를 그리지 않는다 */
  travelTime: FetchTravelTime | null;
  /** 핀 페이지를 열 수 있는지. 페이지는 실시간 서버의 다른 문서다 */
  pages: boolean;
  /** 읽은 댓글과 다녀온 곳을 적는 이 기기의 저장소. 꺼내기만 해도 던질 수 있다 */
  openStorage: () => KeyValueStorage;
}

/** 진짜 여행이 쓰는 것. 참여자 토큰으로 API 서버를 부른다 */
export function createApiServices(tripId: string, token: string): TripServices {
  return {
    search: createApiPlaceSearch(() => token),
    searchSource: PLACE_SEARCH_ATTRIBUTION,
    nearestStation: (latlng) => nearestStation(token, latlng),
    preview: (text) => previewCandidates(tripId, token, text),
    extract: {
      status: () => getPlaceExtractStatus(tripId, token),
      names: (text) => extractPlaceNames(tripId, token, text),
    },
    travelTime: (mode, from, to) => travelTime(token, mode, from, to),
    pages: true,
    openStorage: () => localStorage,
  };
}
