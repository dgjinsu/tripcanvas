import { isApiError } from "../api/client";
import type { Participant, Trip, TripSummary } from "../api/endpoints";
import { decodeParticipantToken } from "../auth/participantToken";
import {
  listUsableTokens,
  readUsableToken,
  removeToken,
  saveToken,
  type KeyValueStorage,
} from "../auth/tokenStorage";
import { splitTrips } from "../trip/tripList";

// 공유받은 링크를 넣을 여행 고르기(결정 0039). 고를 수 있는 여행은 두 가지다.
// 1. 이 기기에 편집 권한 토큰이 있는 여행(초대받은 여행과 만든 여행)
// 2. 로그인한 사람이 만든 여행. 토큰이 없으면 고를 때 받는다
// 보기 권한 여행은 넣을 수 없어서 뺀다.

export interface ShareTrip {
  trip: Trip;
  /** 내보낸 사람은 뺀다 */
  participants: Participant[];
  /** 로그인한 내가 만든 여행이다. 토큰을 다시 받을 수 있다 */
  mine: boolean;
  /** 이 기기에 있는 편집 권한 토큰. 없으면 고를 때 받는다 */
  token: string | null;
  /**
   * 이 기기에 그 여행의 보기 토큰이 있다. 여행 화면은 그 토큰으로 열려 기기 저장본을 읽지 않는다.
   * 그래서 보내지 못한 후보를 여행 화면에 맡길 수 없다.
   */
  viewHere: boolean;
}

export interface ShareTrips {
  trips: ShareTrip[];
  loggedIn: boolean;
  /** 보기 권한이라 뺀 여행 수 */
  viewOnly: number;
  /** 받지 못한 여행이 있을 때의 오류. 다 받았으면 null이다 */
  error: unknown;
}

export interface ShareTripsDeps {
  storage: KeyValueStorage;
  /** 지금(밀리초). 토큰 만료와 여행 순서(여행지의 오늘)에 쓴다 */
  now: () => number;
  /** 내가 만든 여행. 로그인하지 않았으면 401을 던진다 */
  listMyTrips: () => Promise<TripSummary[]>;
  getTrip: (tripId: string, token: string) => Promise<Trip>;
  getParticipants: (tripId: string, token: string) => Promise<Participant[]>;
}

/** 넣을 수 있는 여행을 모은다. 다가오는 여행을 출발이 가까운 순서로 먼저, 지난 여행을 뒤에 둔다 */
export async function loadShareTrips(
  deps: ShareTripsDeps,
): Promise<ShareTrips> {
  let error: unknown = null;
  let loggedIn = true;
  let mine: TripSummary[] = [];
  try {
    mine = await deps.listMyTrips();
  } catch (caught) {
    loggedIn = false;
    if (!isApiError(caught, 401)) {
      error = caught;
    }
  }

  const mineIds = new Set(mine.map((trip) => trip.id));
  const stored = listUsableTokens(deps.storage, deps.now());
  const editTokens = new Map(
    stored
      .filter((entry) => entry.stored.claims.role === "EDIT")
      .map((entry) => [entry.tripId, entry.stored.token]),
  );
  const viewIds = new Set(
    stored
      .filter((entry) => entry.stored.claims.role === "VIEW")
      .map((entry) => entry.tripId),
  );
  const joined = await Promise.all(
    [...editTokens]
      .filter(([tripId]) => !mineIds.has(tripId))
      .map(async ([tripId, token]): Promise<ShareTrip | null> => {
        try {
          const [trip, participants] = await Promise.all([
            deps.getTrip(tripId, token),
            deps.getParticipants(tripId, token),
          ]);
          return {
            trip,
            participants: present(participants),
            mine: false,
            token,
            viewHere: false,
          };
        } catch (caught) {
          // 내보내졌거나 지워진 여행이다. 첫 화면의 목록처럼 못 쓰는 토큰을 지운다.
          if (isApiError(caught, 401) || isApiError(caught, 404)) {
            removeToken(deps.storage, tripId);
          } else {
            error ??= caught;
          }
          return null;
        }
      }),
  );

  const all: ShareTrip[] = [
    ...mine.map((trip) => ({
      trip,
      participants: present(trip.participants),
      mine: true,
      token: editTokens.get(trip.id) ?? null,
      viewHere: viewIds.has(trip.id),
    })),
    ...joined.filter((option) => option !== null),
  ];
  const { upcoming, past } = splitTrips(
    all.map((option) => ({
      startDate: option.trip.startDate,
      endDate: option.trip.endDate,
      country: option.trip.country,
      region: option.trip.region,
      timeZone: option.trip.timeZone,
      option,
    })),
    deps.now(),
  );
  return {
    trips: [...upcoming, ...past].map((dated) => dated.option),
    loggedIn,
    viewOnly: [...viewIds].filter((id) => !mineIds.has(id)).length,
    error,
  };
}

function present(participants: readonly Participant[]): Participant[] {
  return participants.filter((p) => p.removed !== true);
}

/** 처음 고를 여행. 하나뿐이면 그 여행이고, 여럿이면 사람이 고르게 null이다 */
export function initialTripId(trips: readonly ShareTrip[]): string | null {
  return trips.length === 1 ? (trips[0]?.trip.id ?? null) : null;
}

/**
 * 만든 사람의 편집 권한 토큰을 새로 받는다.
 * 이 기기에 그 여행의 쓸 수 있는 토큰이 이미 있으면 덮지 않는다. 보기 링크로 들어가 둔 기기의 이름이 바뀌지 않게 한다.
 */
export async function issueShareToken(
  tripId: string,
  deps: {
    storage: KeyValueStorage;
    now: () => number;
    issueOwnerToken: (tripId: string) => Promise<string>;
  },
): Promise<string> {
  const token = await deps.issueOwnerToken(tripId);
  if (decodeParticipantToken(token)?.role !== "EDIT") {
    throw new Error("API가 준 참여자 토큰이 편집 권한이 아니다");
  }
  if (readUsableToken(deps.storage, tripId, deps.now()) === null) {
    saveToken(deps.storage, tripId, token);
  }
  return token;
}

/** 후보를 넣으면 바로 보게 될 다른 사람들의 이름. 나는 뺀다 */
export function otherNames(trip: ShareTrip, meId: string | null): string[] {
  return trip.participants.filter((p) => p.id !== meId).map((p) => p.nickname);
}
