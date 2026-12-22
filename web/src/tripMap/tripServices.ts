// 여행 지도 화면이 바깥에 맡기는 일을 한 묶음으로 모은다(결정 0068).
// 진짜 여행은 API 서버와 이 기기의 저장소를 쓴다. 견본 여행은 demo/demoServices.ts로 통째로 바꿔 끼운다.
import {
  closeRecap,
  fetchPhoto,
  getExchangeRate,
  getWorldPlaceDetails,
  getPushKey,
  getRecapState,
  nearestStation,
  leaveTrip,
  notifyComment,
  previewCandidates,
  publishRecap,
  savePushSubscription,
  travelTime,
  worldNearestStation,
  type ExchangeRate,
  type CommentNotice,
  type NearestStation,
  type PushDevice,
  type PushPrefs,
  type PastedCandidate,
  type RecapContent,
  type RecapState,
} from "../api/endpoints";
import { isApiError } from "../api/client";
import type { KeyValueStorage } from "../auth/tokenStorage";
import type { LatLng } from "../geo/latLng";
import {
  createApiPlaceSearch,
  PLACE_SEARCH_ATTRIBUTION,
  type PlaceSearch,
} from "../places/placeSearch";
import {
  findPagePhotos,
  type PagePhotoResult,
} from "../realtime/pagePhotoFinder";
import {
  apiWorldSearch,
  createWorldPlaceSearch,
  WORLD_SEARCH_ATTRIBUTION,
} from "../places/worldPlaceSearch";
import { createLimiter } from "../places/placeResolver";
import { DOMESTIC } from "../trip/countries";
import type { FetchPlaceDetails } from "../places/placeDetails";
import type { FetchTravelTime } from "./travelTimeStore";

/** 여행 기록에 고를 사진(결정 0082). 핀 페이지에서 찾고, 고르는 동안 작게 보여 줄 사진을 받는다 */
export interface RecapPhotoSource {
  /** 핀 id → 그 페이지에 올린 이 여행의 사진 id. 읽지 못한 페이지는 `failed`에 있다. `signal`로 멈춘다 */
  find: (
    pinIds: readonly string[],
    signal: AbortSignal,
  ) => Promise<PagePhotoResult>;
  load: (photoId: string) => Promise<Blob>;
}

/** 여행 기록의 링크. 만든 사람의 세션으로 부른다(결정 0082) */
export interface RecapLinkApi {
  state: () => Promise<RecapState>;
  publish: (content: RecapContent) => Promise<RecapState>;
  close: () => Promise<void>;
}

/** 댓글 알림(결정 0092). 이 기기의 구독을 적고, 댓글을 쓴 뒤 알림을 부탁한다 */
export interface PushApi {
  /** 서버의 공개 키. 서버에 키가 없으면 null이다 */
  key: () => Promise<string | null>;
  /** 이 기기의 구독을 이 여행에 적는다. 두 종류를 모두 끄면 지운다 */
  save: (device: PushDevice, prefs: PushPrefs) => Promise<void>;
  /** 받는 사람에게 알려 달라고 부탁한다. 편집 권한만 부른다 */
  notify: (notice: CommentNotice) => Promise<void>;
}

export interface TripServices {
  /** 장소 검색과 좌표의 주소 */
  search: PlaceSearch;
  /** 검색 결과 아래에 적는 글. 어디서 찾은 장소인지 알린다 */
  searchSource: string;
  /** 숙소에서 가까운 역. 국내는 카카오(결정 0023), 해외는 OpenStreetMap(결정 0106)으로 찾는다 */
  nearestStation: (latlng: LatLng) => Promise<NearestStation>;
  /** 숙소 비교표 아래에 적는 가까운 역의 출처. null이면 적지 않는다 */
  stationSource: string | null;
  /** 붙여 넣은 글을 후보로 나눈다. null이면 붙여넣기 자리에 쓸 수 없다고 알린다 */
  preview: ((text: string) => Promise<PastedCandidate[]>) | null;
  /** 구간 이동 시간. null이면 `이동 시간 보기`를 그리지 않는다 */
  travelTime: FetchTravelTime | null;
  /** 핀 페이지를 열 수 있는지. 페이지는 실시간 서버의 다른 문서다 */
  pages: boolean;
  /** 읽은 댓글과 다녀온 곳을 적는 이 기기의 저장소. 꺼내기만 해도 던질 수 있다 */
  openStorage: () => KeyValueStorage;
  /** 여행 기록의 사진. null이면 사진 없이 미리 본다 */
  recapPhotos: RecapPhotoSource | null;
  /** 여행 기록의 링크. 만든 사람에게만 쓴다. null이면 미리 보기만 한다 */
  recapLink: RecapLinkApi | null;
  /** 이 참여자가 여행에서 나간다(결정 0085). null이면 `여행에서 나가기`를 그리지 않는다 */
  leaveTrip: (() => Promise<void>) | null;
  /** 가계부의 오늘 기준 환율(결정 0094). null이면 사람이 환율을 적는다 */
  exchangeRate: ((currency: string) => Promise<ExchangeRate>) | null;
  /** 댓글 알림(결정 0092). null이면 `이 기기 알림`을 그리지 않고 알림을 부탁하지 않는다 */
  push: PushApi | null;
  /** 해외 장소의 영업시간, 전화, 웹사이트(결정 0105). null이면 핀 카드에 그리지 않고 영업시간 경고도 없다 */
  placeDetails: FetchPlaceDetails | null;
}

/** 해외 숙소의 가까운 역을 적은 자료의 출처. OpenStreetMap 자료를 쓰면 꼭 적는다(ODbL, 결정 0106) */
export const WORLD_STATION_ATTRIBUTION =
  "가까운 역: Photon · © OpenStreetMap 기여자. 역 이름은 영어나 현지 이름이에요.";

/**
 * 진짜 여행이 쓰는 것. 참여자 토큰으로 API 서버를 부른다.
 * 해외 여행(`country`가 KR이 아님)은 해외 장소 검색과 OpenStreetMap의 가까운 역을 쓰고,
 * 카카오에만 있는 이동 시간을 끈다(결정 0088, 0106).
 */
export function createApiServices(
  tripId: string,
  token: string,
  country: string = DOMESTIC,
): TripServices {
  const overseas = country !== DOMESTIC;
  // 해외 역 찾기는 서버 전체에서 간격을 두고 부른다. 숙소가 여럿이어도 한 번에 하나씩 보내 차례가 밀리지 않게 한다.
  const oneStationAtATime = createLimiter(1);
  return {
    search: overseas
      ? createWorldPlaceSearch(
          apiWorldSearch(() => token),
          country,
        )
      : createApiPlaceSearch(() => token),
    searchSource: overseas
      ? WORLD_SEARCH_ATTRIBUTION
      : PLACE_SEARCH_ATTRIBUTION,
    nearestStation: overseas
      ? (latlng) => oneStationAtATime(() => worldNearestStation(token, latlng))
      : (latlng) => nearestStation(token, latlng),
    stationSource: overseas ? WORLD_STATION_ATTRIBUTION : null,
    preview: (text) => previewCandidates(tripId, token, text),
    travelTime: overseas
      ? null
      : (mode, from, to) => travelTime(token, mode, from, to),
    pages: true,
    openStorage: () => localStorage,
    recapPhotos: {
      find: (pinIds, signal) =>
        findPagePhotos(pinIds, { tripId, token, signal }),
      load: (photoId) =>
        fetchPhoto(token, `/api/trips/${tripId}/photos/${photoId}`),
    },
    recapLink: {
      state: () => getRecapState(tripId),
      publish: (content) => publishRecap(tripId, content),
      close: () => closeRecap(tripId),
    },
    // 404는 이미 여행이 없다는 뜻이다. 나간 것과 같이 본다.
    // 401은 토큰이 만료됐을 수도 있어 나간 것으로 보지 않는다. 부른 쪽이 토큰을 다시 찾는다.
    leaveTrip: () =>
      leaveTrip(tripId, token).catch((error: unknown) => {
        if (isApiError(error, 404)) {
          return;
        }
        throw error;
      }),
    exchangeRate: (currency) => getExchangeRate(token, currency),
    push: {
      key: getPushKey,
      save: (device, prefs) =>
        savePushSubscription(tripId, token, device, prefs),
      notify: (notice) => notifyComment(tripId, token, notice),
    },
    placeDetails: overseas
      ? (osmIds) =>
          getWorldPlaceDetails(token, osmIds).then(({ places }) => places)
      : null,
  };
}
