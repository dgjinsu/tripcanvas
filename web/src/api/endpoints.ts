import type { Role } from "../auth/participantToken";
import { apiGetBlob, apiRequest, apiSendBytes, isApiError } from "./client";

// M2·M3 API. 경로와 모양은 docs/architecture.md의 'API'를 따른다.

export interface Trip {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  region: string;
  /**
   * 여행하는 나라(ISO 3166-1 alpha-2, 결정 0088). KR이면 국내 여행이다.
   * 나라를 모르던 때 이 기기에 저장한 여행 정보에는 없다. 읽을 때는 `trip/countries.ts`의 `tripCountry`를 쓴다
   */
  country?: string;
  /**
   * 여행 설정에서 고른 시간대(IANA 이름, 결정 0095). 시간대가 여럿인 나라에서만 고른다. 고르지 않았으면 null이다.
   * 이 값이 없던 때 저장한 여행 정보에는 없다. 읽을 때는 `trip/timeZones.ts`의 `tripTimeZone`을 쓴다
   */
  timeZone?: string | null;
  /**
   * 만든 사람이 보관한 시각(ISO 8601, 결정 0108). 보관하지 않았으면 없다.
   * 보관한 여행은 목록에서 '보관한 여행'으로 접는다. 여행은 그대로 열고 고친다
   */
  archivedAt?: string | null;
}

export interface TripSummary extends Trip {
  pinCount: number;
  /** 들어온 순서. 만든 사람이 맨 앞이다 */
  participants: Participant[];
}

export interface Participant {
  id: string;
  nickname: string;
  color: string;
  /** 만든 사람만 true다. 만든 사람은 색이 아니라 이 값으로 알아본다. */
  owner: boolean;
  /**
   * 만든 사람이 내보낸 사람이면 true다(결정 0036). 여행의 참여자 목록에만 들어 있다.
   * 표와 핀의 이름을 찾는 데만 쓰고, 참여자 목록과 아바타에서는 뺀다. 없으면 false로 본다.
   */
  removed?: boolean;
  /**
   * 편집 링크로 들어온 적이 있으면 `EDIT`, 보기 링크로만 들어왔으면 `VIEW`다(결정 0103).
   * 그 사람 토큰의 권한과 다를 수 있다. `VIEW`인 사람은 준비물과 가계부의 인원에서 뺀다(`isTraveler`).
   * 이 결정 전의 API 서버와 이 기기에 저장한 여행 정보에는 없다. 없으면 `EDIT`으로 본다.
   */
  role?: Role;
}

/** 마지막에 동의한 약관과 처리방침의 판(시행일)과 시각(결정 0093) */
export interface Consent {
  termsVersion: string;
  privacyVersion: string;
  agreedAt: string;
}

export interface Me {
  nickname: string;
  /** 마지막에 동의한 판. 동의한 적이 없으면 null이다. 이 값이 없던 서버라면 빠져 있다 */
  consent?: Consent | null;
  /** 지금 판에 동의하지 않았으면 true다. 그동안 카카오 계정 API는 403 `CONSENT_REQUIRED`다 */
  consentRequired?: boolean;
}

/** 이용약관과 개인정보 처리방침 가운데 이 화면이 보여 준 판 */
export interface ConsentVersions {
  termsVersion: string;
  privacyVersion: string;
}

export interface NewTrip {
  title: string;
  startDate: string;
  endDate: string;
  region: string;
  country: string;
  /** 고른 시간대. 빈 글이면 고르지 않은 것이다. 고칠 때 나라가 바뀌었으면 서버가 지운다 */
  timeZone: string;
}

export interface CreatedTrip {
  trip: Trip;
  participantToken: string;
}

/** 권한마다 지금 열린 초대 코드. 닫은 링크는 null이다(결정 0036) */
export interface InviteCodes {
  edit: string | null;
  view: string | null;
}

export interface InviteInfo {
  trip: Trip;
  role: Role;
  participants: Participant[];
  pinCount: number;
}

export type JoinRequest =
  { nickname: string; color: string } | { participantId: string };

export interface Joined {
  tripId: string;
  participantId: string;
  role: Role;
  participantToken: string;
}

const session = { type: "session" } as const;

function participant(token: string) {
  return { type: "participant", token } as const;
}

function path(...segments: string[]): string {
  return "/api/" + segments.map(encodeURIComponent).join("/");
}

/** 로그인한 사람. 로그인하지 않았으면 null이다. */
export async function getMe(): Promise<Me | null> {
  try {
    return await apiRequest<Me>("GET", "/api/me", { auth: session });
  } catch (error) {
    if (isApiError(error, 401)) {
      return null;
    }
    throw error;
  }
}

/**
 * 지금 판의 약관과 처리방침에 동의한다(결정 0093). 서버의 판과 다르면 409 `CONSENT_OUTDATED`다.
 * 답은 `getMe`와 같은 모양이다.
 */
export function agreeToTerms(versions: ConsentVersions): Promise<Me> {
  return apiRequest<Me>("POST", "/api/me/consent", {
    auth: session,
    body: versions,
  });
}

export function logout(): Promise<void> {
  return apiRequest<void>("POST", "/api/logout", { auth: session });
}

/**
 * 탈퇴한다(결정 0089). 내가 만든 여행을 모두 지우고 세션을 끝낸다. 되돌릴 수 없다.
 * 이 기기의 여행 값은 화면이 지운다.
 */
export function deleteAccount(): Promise<void> {
  return apiRequest<void>("DELETE", "/api/me", { auth: session });
}

export function createTrip(trip: NewTrip): Promise<CreatedTrip> {
  return apiRequest<CreatedTrip>("POST", "/api/trips", {
    auth: session,
    body: trip,
  });
}

export function listMyTrips(): Promise<TripSummary[]> {
  return apiRequest<TripSummary[]>("GET", "/api/trips", { auth: session });
}

export async function issueOwnerToken(tripId: string): Promise<string> {
  const result = await apiRequest<{ participantToken: string }>(
    "POST",
    path("trips", tripId, "token"),
    { auth: session },
  );
  return result.participantToken;
}

export function getInviteCodes(tripId: string): Promise<InviteCodes> {
  return apiRequest<InviteCodes>("GET", path("trips", tripId, "invites"), {
    auth: session,
  });
}

/** 그 권한의 초대 링크를 새로 만든다. 이전 링크는 막힌다(결정 0036) */
export function renewInvite(tripId: string, role: Role): Promise<InviteCodes> {
  return apiRequest<InviteCodes>("POST", path("trips", tripId, "invites"), {
    auth: session,
    body: { role },
  });
}

/** 그 권한의 초대 링크를 닫는다. 새로 만들 때까지 아무도 그 링크로 들어오지 못한다 */
export function closeInvite(tripId: string, role: Role): Promise<InviteCodes> {
  return apiRequest<InviteCodes>(
    "DELETE",
    path("trips", tripId, "invites", role),
    { auth: session },
  );
}

/** 참여자를 내보낸다. 그 사람의 토큰과 실시간 연결이 끊긴다(결정 0036) */
export function removeParticipant(
  tripId: string,
  participantId: string,
): Promise<void> {
  return apiRequest<void>(
    "DELETE",
    path("trips", tripId, "participants", participantId),
    { auth: session },
  );
}

/** 여행을 보관한다(결정 0108). 목록에서 접을 뿐 여행은 그대로다. 보관한 시각이 든 여행을 돌려준다 */
export function archiveTrip(tripId: string): Promise<Trip> {
  return apiRequest<Trip>("PUT", path("trips", tripId, "archive"), {
    auth: session,
  });
}

/** 보관을 되돌린다(결정 0108). `archivedAt`이 없는 여행을 돌려준다 */
export function unarchiveTrip(tripId: string): Promise<Trip> {
  return apiRequest<Trip>("DELETE", path("trips", tripId, "archive"), {
    auth: session,
  });
}

/** 여행을 지운다. 참여자, 초대, 여행 문서가 함께 지워진다(결정 0036) */
export function deleteTrip(tripId: string): Promise<void> {
  return apiRequest<void>("DELETE", path("trips", tripId), { auth: session });
}

/**
 * 참여자가 스스로 여행에서 나간다(결정 0085). 만든 사람이 내보낸 것과 같은 상태가 된다.
 * 이미 나간 토큰으로 다시 불러도 같은 답이다. 만든 사람은 403이다
 */
export function leaveTrip(tripId: string, token: string): Promise<void> {
  return apiRequest<void>("POST", path("trips", tripId, "leave"), {
    auth: participant(token),
  });
}

export function getTrip(tripId: string, token: string): Promise<Trip> {
  return apiRequest<Trip>("GET", path("trips", tripId), {
    auth: participant(token),
  });
}

/** 제목, 기간, 지역, 나라, 시간대를 고친다. 편집 권한 토큰이어야 한다(결정 0033, 0088, 0095) */
export function updateTrip(
  tripId: string,
  token: string,
  input: NewTrip,
): Promise<Trip> {
  return apiRequest<Trip>("PUT", path("trips", tripId), {
    auth: participant(token),
    body: input,
  });
}

export function getParticipants(
  tripId: string,
  token: string,
): Promise<Participant[]> {
  return apiRequest<Participant[]>(
    "GET",
    path("trips", tripId, "participants"),
    {
      auth: participant(token),
    },
  );
}

export function getInvite(code: string): Promise<InviteInfo> {
  return apiRequest<InviteInfo>("GET", path("invites", code));
}

export function joinInvite(
  code: string,
  request: JoinRequest,
): Promise<Joined> {
  return apiRequest<Joined>("POST", path("invites", code, "join"), {
    body: request,
  });
}

// --- M3: 장소(결정 0016) ---
// 카카오 장소 API를 API 서버가 대신 부른다. 응답은 화면 메모리에만 두고 저장하지 않는다(결정 0007).

import type { LatLng } from "../geo/latLng";

export type { LatLng };

/** 카카오 키워드 검색 결과 하나. 빈 값은 null이다. */
export interface Place {
  /** 카카오 장소 id. 해외 장소 검색 결과면 `osm`과 같은 값이다 */
  placeId: string;
  name: string | null;
  category: string | null;
  address: string | null;
  roadAddress: string | null;
  phone: string | null;
  lat: number;
  lng: number;
  placeUrl: string | null;
  /**
   * 해외 장소 검색(OpenStreetMap)의 결과면 그 장소 id. `node/123` 꼴이다(결정 0087).
   * 이 장소로는 카카오 핀이 아니라 위치와 이름을 담은 직접 핀을 만든다.
   */
  osm?: string;
  /** 해외 장소 검색 결과의 나라. ISO 3166-1 alpha-2다. 모르면 없다 */
  countryCode?: string;
}

export interface PlaceSearchResult {
  places: Place[];
  /** 다음 쪽이 없으면 true다. */
  isEnd: boolean;
}

/** 좌표의 주소. 바다처럼 주소가 없는 좌표면 둘 다 null이다. */
export interface Address {
  address: string | null;
  roadAddress: string | null;
}

/**
 * 키워드로 장소를 찾는다. 한 쪽에 15개, page는 1~3이다.
 * `center`가 있으면 그 자리에서 가까운 결과가 먼저 온다. 먼 장소도 빠지지 않는다(결정 0040).
 */
export function searchPlaces(
  token: string,
  query: string,
  page = 1,
  center?: LatLng,
): Promise<PlaceSearchResult> {
  const params = new URLSearchParams({ query, page: String(page) });
  if (center) {
    params.set("lat", String(center.lat));
    params.set("lng", String(center.lng));
  }
  return apiRequest<PlaceSearchResult>("GET", `/api/places/search?${params}`, {
    auth: participant(token),
  });
}

/** 좌표의 지번·도로명 주소를 찾는다. */
export function addressAt(token: string, latlng: LatLng): Promise<Address> {
  const params = new URLSearchParams({
    lat: String(latlng.lat),
    lng: String(latlng.lng),
  });
  return apiRequest<Address>("GET", `/api/places/address?${params}`, {
    auth: participant(token),
  });
}

// --- 해외 장소 검색(결정 0087, 0096) ---
// API 서버가 OpenStreetMap 자료를 찾는 Photon을 대신 부른다. 쪽이 없고 한 번에 15개까지다.
// 한글이 든 검색어는 Nominatim으로 찾는다. 이름이 한국어로 온다.

/** 해외 장소 하나. 이름과 좌표를 핀에 저장해도 된다(ODbL) */
export interface WorldPlace {
  /** `node/123`, `way/123`, `relation/123` */
  osmId: string;
  name: string;
  category: string | null;
  address: string | null;
  lat: number;
  lng: number;
  countryCode: string | null;
}

export interface WorldSearchResult {
  places: WorldPlace[];
}

/** 해외 장소를 이름으로 찾는다. `near`가 있으면 그 자리에서 가까운 결과가 먼저 온다 */
export function searchWorldPlaces(
  token: string,
  query: string,
  near?: LatLng,
): Promise<WorldSearchResult> {
  const params = new URLSearchParams({ query });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lng", String(near.lng));
  }
  return apiRequest<WorldSearchResult>(
    "GET",
    `/api/places/world/search?${params}`,
    { auth: participant(token) },
  );
}

/**
 * 해외 장소를 한국어로 찾는다(결정 0096). 검색어에 한글이 있어야 한다.
 * API 서버가 Nominatim을 서버 전체에서 1초에 한 번까지만 부른다. 사람이 검색을 누를 때만 부른다.
 */
export function searchWorldPlacesInKorean(
  token: string,
  query: string,
  near?: LatLng,
): Promise<WorldSearchResult> {
  const params = new URLSearchParams({ query });
  if (near) {
    params.set("lat", String(near.lat));
    params.set("lng", String(near.lng));
  }
  return apiRequest<WorldSearchResult>(
    "GET",
    `/api/places/world/korean-search?${params}`,
    { auth: participant(token) },
  );
}

/** 해외 좌표의 주소. 주소가 없는 좌표면 null이다 */
export function worldAddressAt(
  token: string,
  latlng: LatLng,
): Promise<{ address: string | null }> {
  const params = new URLSearchParams({
    lat: String(latlng.lat),
    lng: String(latlng.lng),
  });
  return apiRequest<{ address: string | null }>(
    "GET",
    `/api/places/world/address?${params}`,
    { auth: participant(token) },
  );
}

/**
 * OpenStreetMap에 적힌 해외 장소의 영업시간, 전화, 웹사이트(결정 0105). 없는 값은 null이다.
 * 이 값은 문서에 쓰지 않는다. 여행 화면의 메모리에만 둔다.
 */
export interface WorldPlaceDetails {
  osmId: string;
  /** OSM `opening_hours` 태그 그대로다. `trip/openingHours.ts`로 읽는다 */
  openingHours: string | null;
  phone: string | null;
  /** http(s) 주소 */
  website: string | null;
}

/**
 * 해외 장소 1~50곳의 영업시간, 전화, 웹사이트. 보낸 차례대로 온다.
 * API 서버가 Nominatim을 서버 전체에서 1초에 한 번까지 부르고, 받은 값을 장소마다 하루 기억한다.
 */
export function getWorldPlaceDetails(
  token: string,
  osmIds: readonly string[],
): Promise<{ places: WorldPlaceDetails[] }> {
  const params = new URLSearchParams();
  for (const osmId of osmIds) {
    params.append("osm", osmId);
  }
  return apiRequest<{ places: WorldPlaceDetails[] }>(
    "GET",
    `/api/places/world/details?${params}`,
    { auth: participant(token) },
  );
}

// --- M4: 붙여넣기로 후보 모으기(F-11, 결정 0022) ---
// 서버는 줄을 나누고 링크의 제목·설명·사진만 읽는다. 위치는 화면이 searchPlaces로 따로 찾는다.

/** NAME: 장소 이름 줄. LINK: 읽으려 한 링크. KAKAO_MAP: 카카오맵 링크. 서버가 읽지 않는다 */
export type CandidateKind = "NAME" | "LINK" | "KAKAO_MAP";

/** 링크를 읽은 결과. OK: 읽었다. FAILED: 못 읽었다. BLOCKED: 내부망 주소라 연결하지 않았다 */
export type LinkStatus = "OK" | "FAILED" | "BLOCKED";

/** 후보 한 줄. 종류마다 채우는 필드가 다르고 나머지는 null이다(docs/architecture.md 'API > M4'). */
export interface PastedCandidate {
  kind: CandidateKind;
  /** 이 후보가 나온 줄. 앞뒤 공백만 지웠다 */
  line: string;
  /** NAME: 목록 표시를 뗀 장소 이름 */
  name: string | null;
  /** LINK, KAKAO_MAP: 붙여 넣은 링크 */
  url: string | null;
  /** KAKAO_MAP: 링크 안의 장소 id. 짧은 링크(kko.to)면 null이다 */
  kakaoPlaceId: string | null;
  /** LINK: 읽은 결과 */
  status: LinkStatus | null;
  /** LINK이고 OK: 페이지 제목. 없으면 null */
  title: string | null;
  description: string | null;
  /** 대표 사진의 원본 주소 */
  imageUrl: string | null;
}

/** 붙여 넣은 글을 후보로 나누고 링크를 읽는다. 편집 권한 토큰이어야 한다. 최악 3초 남짓 걸린다. */
export async function previewCandidates(
  tripId: string,
  token: string,
  text: string,
): Promise<PastedCandidate[]> {
  const result = await apiRequest<{ candidates: PastedCandidate[] }>(
    "POST",
    path("trips", tripId, "candidates", "preview"),
    { auth: participant(token), body: { text } },
  );
  return result.candidates;
}

// --- 가계부 환율(결정 0094) ---

/** 그 통화 1단위가 몇 원인지. API 서버가 Frankfurter에서 받아 한 시간 둔다 */
export interface ExchangeRate {
  /** ISO 4217 */
  currency: string;
  /** 1단위(1엔, 1달러)가 몇 원인지 */
  rate: number;
  /** 기준 날짜(`2026-12-21`) */
  date: string;
}

/** 오늘 기준 환율. 모르는 통화면 404, 출처가 꺼졌거나 실패하면 502다 */
export function getExchangeRate(
  token: string,
  currency: string,
): Promise<ExchangeRate> {
  return apiRequest<ExchangeRate>(
    "GET",
    `/api/exchange-rates/${encodeURIComponent(currency)}`,
    { auth: participant(token) },
  );
}

// --- M4: 숙소 비교의 가까운 역(F-13, 결정 0023, 해외는 0106) ---

/** 가장 가까운 역. 반경 5km 안에 역이 없으면 셋 다 null이다 */
export interface NearestStation {
  /**
   * 역 이름. 국내는 카카오가 주는 이름("해운대역 2호선"),
   * 해외는 OpenStreetMap의 영어나 현지 이름("Shinjuku-sanchome")이다
   */
  name: string | null;
  /** 좌표에서 역까지 직선 거리(m) */
  distance: number | null;
  /** 걸어서 걸리는 시간(분). 서버가 직선 거리로 어림한다 */
  walkMinutes: number | null;
}

/** 좌표에서 가장 가까운 지하철역. 카카오 응답이라 화면도 저장하거나 캐시하지 않는다 */
export function nearestStation(
  token: string,
  latlng: LatLng,
): Promise<NearestStation> {
  const params = new URLSearchParams({
    lat: String(latlng.lat),
    lng: String(latlng.lng),
  });
  return apiRequest<NearestStation>(
    "GET",
    `/api/places/nearest-station?${params}`,
    { auth: participant(token) },
  );
}

/**
 * 해외 숙소에서 가장 가까운 철도역(결정 0106). API 서버가 Photon에서 OpenStreetMap 자료로 찾는다.
 * 서버 전체에서 간격을 두고 부르므로 한 번에 하나씩 부른다. 많이 밀리면 503 `WORLD_STATION_BUSY`다
 */
export function worldNearestStation(
  token: string,
  latlng: LatLng,
): Promise<NearestStation> {
  const params = new URLSearchParams({
    lat: String(latlng.lat),
    lng: String(latlng.lng),
  });
  return apiRequest<NearestStation>(
    "GET",
    `/api/places/world/nearest-station?${params}`,
    { auth: participant(token) },
  );
}

// --- 2단계: 구간 이동 시간(결정 0050) ---

/** 이동 방법. 걷기나 대중교통이다 */
export type TravelMode = "walk" | "transit";

/** 두 자리 사이의 이동 시간. `status`가 `OK`가 아니면 나머지는 null이다 */
export interface TravelTime {
  status: "OK" | "NO_ROUTE" | "SAME_PLACE";
  seconds: number | null;
  meters: number | null;
  /** 갈아타는 횟수. 걷기는 null이다 */
  transfers: number | null;
}

/**
 * 지금 출발하면 걸리는 시간. 하루에 부를 수 있는 횟수를 서비스 전체가 나눠 쓴다.
 * 카카오 응답이라 화면도 저장하거나 캐시하지 않는다(결정 0007).
 */
export function travelTime(
  token: string,
  mode: TravelMode,
  from: LatLng,
  to: LatLng,
): Promise<TravelTime> {
  const params = new URLSearchParams({
    mode,
    fromLat: String(from.lat),
    fromLng: String(from.lng),
    toLat: String(to.lat),
    toLng: String(to.lng),
  });
  return apiRequest<TravelTime>("GET", `/api/places/travel-time?${params}`, {
    auth: participant(token),
  });
}

// --- M5: 사진 올리기(#21, 결정 0034) ---
// 사진은 API 서버를 거쳐 파일 저장소에 넣는다. 핀 페이지에는 돌려받은 `url`만 들어간다.

/** 올린 사진. `url`은 `/api/trips/{여행 id}/photos/{사진 id}`이고, 볼 때도 참여자 토큰이 필요하다 */
export interface UploadedPhoto {
  id: string;
  url: string;
  /** 저장한 크기(바이트) */
  size: number;
  /** 이 사진을 넣은 뒤 여행에 올린 사진 크기의 합(바이트) */
  tripUsage: number;
  /** 여행의 사진 용량 상한(바이트) */
  tripQuota: number;
}

/** 사진을 올린다. 편집 권한이어야 한다. 화면이 긴 변 2000px JPEG로 줄여 보낸다 */
export function uploadPhoto(
  token: string,
  tripId: string,
  photo: Blob,
): Promise<UploadedPhoto> {
  return apiSendBytes<UploadedPhoto>(
    `/api/trips/${encodeURIComponent(tripId)}/photos`,
    token,
    photo,
    photo.type || "image/jpeg",
  );
}

/** 사진 파일을 받는다. 편집과 보기 권한 모두 된다. `url`은 uploadPhoto가 돌려준 주소다 */
export function fetchPhoto(token: string, url: string): Promise<Blob> {
  return apiGetBlob(url, token);
}

// --- 여행 기록(결정 0082) ---

/** 기록의 한 곳. 사람이 쓴 이름과 찾은 말, 사람이 찍은 좌표, 카카오 장소 id만 든다(결정 0007) */
export interface RecapPlace {
  name: string;
  kakaoPlaceId: string | null;
  lat: number | null;
  lng: number | null;
}

export interface RecapStop extends RecapPlace {
  /** 사람이 적은 방문 시각. "08:30" */
  visit: string | null;
  memo: string | null;
  /** 이 곳의 핀 페이지에서 고른 사진 */
  photoIds: string[];
}

export interface RecapDay {
  number: number;
  stops: RecapStop[];
  /** 그날 밤 묵은 곳 */
  night: RecapPlace | null;
}

/** 브라우저가 여행 문서로 만들어 올리는 기록의 내용 */
export interface RecapContent {
  days: RecapDay[];
  /** 만든 사람이 넣기로 했을 때만 있다 */
  people: string[] | null;
}

/** 링크로 여는 기록. 제목과 기간은 지금의 여행 값이다 */
export interface PublicRecap extends RecapContent {
  title: string;
  startDate: string;
  endDate: string;
  region: string;
  /** 여행 나라. ISO 3166-1 alpha-2다(결정 0088). 이 값이 없던 서버의 응답에는 없다 */
  country?: string;
  updatedAt: string;
}

/** 만든 사람이 보는 기록의 상태. 꺼져 있으면 token이 null이다 */
export interface RecapState {
  token: string | null;
  updatedAt: string | null;
  photoIds: string[];
}

/** 내 여행의 기록 상태. 만든 사람의 세션으로 부른다 */
export function getRecapState(tripId: string): Promise<RecapState> {
  return apiRequest<RecapState>("GET", path("trips", tripId, "recap"), {
    auth: session,
  });
}

/** 기록을 올린다. 꺼져 있었으면 새 링크로 켠다. 켜져 있으면 링크는 그대로다 */
export function publishRecap(
  tripId: string,
  content: RecapContent,
): Promise<RecapState> {
  return apiRequest<RecapState>("PUT", path("trips", tripId, "recap"), {
    auth: session,
    body: content,
  });
}

/** 기록 링크를 끈다. 바로 막힌다. 다시 켜면 새 링크다 */
export function closeRecap(tripId: string): Promise<void> {
  return apiRequest<void>("DELETE", path("trips", tripId, "recap"), {
    auth: session,
  });
}

/** 링크로 기록을 연다. 로그인하지 않는다 */
export function getPublicRecap(token: string): Promise<PublicRecap> {
  return apiRequest<PublicRecap>("GET", path("recaps", token), {
    auth: { type: "none" },
  });
}

/** 링크로 여는 기록의 사진 주소. 기록에 고른 사진만 받을 수 있다 */
export function recapPhotoUrl(token: string, photoId: string): string {
  return path("recaps", token, "photos", photoId);
}

// --- 웹 푸시(결정 0092) ---
// 구독은 여행마다 기기마다 API 서버에 둔다. 댓글 알림은 화면이 댓글을 쓴 뒤 부탁하고, API 서버가 보낸다.

/** 알림 종류마다 켜고 끈 것. 둘 다 끄면 이 기기에서 꺼진 것이다 */
export interface PushPrefs {
  /** 댓글에서 나를 불렀을 때 */
  mentions: boolean;
  /** 내가 넣은 장소와 내가 댓글을 쓴 장소에 새 댓글이 올 때 */
  comments: boolean;
}

/** 브라우저의 구독. `PushSubscription.toJSON()`과 같은 모양이다 */
export interface PushDevice {
  endpoint: string;
  /** 끌 때는 없어도 된다 */
  keys: { p256dh: string; auth: string } | null;
}

/** 서버가 푸시에 쓰는 공개 키(VAPID). 서버에 키가 없으면 null이다. 로그인하지 않고 부른다 */
export async function getPushKey(): Promise<string | null> {
  const result = await apiRequest<{ publicKey: string | null }>(
    "GET",
    "/api/push/key",
  );
  return typeof result.publicKey === "string" && result.publicKey !== ""
    ? result.publicKey
    : null;
}

/** 이 기기의 구독을 그 여행에 적는다. 두 종류를 모두 끄면 지운다. 보기 권한도 부른다 */
export function savePushSubscription(
  tripId: string,
  token: string,
  device: PushDevice,
  prefs: PushPrefs,
): Promise<void> {
  return apiRequest<void>("PUT", path("trips", tripId, "push-subscription"), {
    auth: participant(token),
    body: { ...device, ...prefs },
  });
}

/** 댓글 알림 부탁. 받는 사람은 화면이 문서에서 계산하고, 서버가 그 여행에 지금 있는 사람만 남긴다 */
export interface CommentNotice {
  pinId: string;
  commentId: string;
  /** 사람이 쓴 이름이나 검색어. 카카오에서 찾은 이름은 보내지 않는다(결정 0007) */
  place: string;
  /** 문서에 쓴 글 그대로다. 부른 사람은 `<@참여자 id>`로 들어 있다. 서버가 이름으로 바꾼다 */
  text: string;
  mentions: string[];
  followers: string[];
}

/** 댓글을 쓴 뒤 알림을 부탁한다. 편집 권한이어야 한다. 서버는 받자마자 답하고 뒤에서 보낸다 */
export function notifyComment(
  tripId: string,
  token: string,
  notice: CommentNotice,
): Promise<void> {
  return apiRequest<void>(
    "POST",
    path("trips", tripId, "comment-notifications"),
    { auth: participant(token), body: notice },
  );
}
