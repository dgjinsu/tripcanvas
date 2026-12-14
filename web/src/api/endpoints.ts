import type { Role } from "../auth/participantToken";
import { apiRequest, isApiError } from "./client";

// M2·M3 API. 경로와 모양은 docs/architecture.md의 'API'를 따른다.

export interface Trip {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  region: string;
}

export interface TripSummary extends Trip {
  pinCount: number;
}

export interface Participant {
  id: string;
  nickname: string;
  color: string;
  /** 만든 사람만 true다. 만든 사람은 색이 아니라 이 값으로 알아본다. */
  owner: boolean;
}

export interface Me {
  nickname: string;
}

export interface NewTrip {
  title: string;
  startDate: string;
  endDate: string;
  region: string;
}

export interface CreatedTrip {
  trip: Trip;
  participantToken: string;
}

export interface InviteCodes {
  edit: string;
  view: string;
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

export function logout(): Promise<void> {
  return apiRequest<void>("POST", "/api/logout", { auth: session });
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

export function getTrip(tripId: string, token: string): Promise<Trip> {
  return apiRequest<Trip>("GET", path("trips", tripId), {
    auth: participant(token),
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
  placeId: string;
  name: string | null;
  category: string | null;
  address: string | null;
  roadAddress: string | null;
  phone: string | null;
  lat: number;
  lng: number;
  placeUrl: string | null;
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

/** 키워드로 장소를 찾는다. 한 쪽에 15개, page는 1~3이다. */
export function searchPlaces(
  token: string,
  query: string,
  page = 1,
): Promise<PlaceSearchResult> {
  const params = new URLSearchParams({ query, page: String(page) });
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
