import type { Role } from "../auth/participantToken";
import { apiRequest, isApiError } from "./client";

// M2 API. 경로와 모양은 docs/architecture.md의 'API'를 따른다.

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
