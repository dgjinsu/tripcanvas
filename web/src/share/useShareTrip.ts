import { useEffect, useState } from "react";
import {
  getParticipants,
  getTrip,
  issueOwnerToken,
  listMyTrips,
} from "../api/endpoints";
import { readUsableToken, removeToken } from "../auth/tokenStorage";
import { todayDate } from "../trip/tripList";
import {
  initialTripId,
  issueShareToken,
  loadShareTrips,
  type ShareTrip,
  type ShareTrips,
} from "./shareTrips";

// 공유받은 것을 넣을 여행 고르기와 그 여행의 토큰(결정 0039).
// 링크 공유(ShareFlow)와 사진 공유(SharePhotosFlow)가 같이 쓴다.

export type TripsState =
  | { kind: "loading" }
  | { kind: "error"; error: unknown }
  | { kind: "ok"; data: ShareTrips };

/** 고른 여행의 토큰. 없으면 목록을 받을 때 있던 토큰을 쓴다 */
export type Access =
  | { kind: "issue" }
  | { kind: "ok"; token: string }
  | { kind: "error"; error: unknown }
  | { kind: "rejected" };

export interface ShareTripChoice {
  trips: TripsState;
  /** 고를 수 있는 여행 */
  options: readonly ShareTrip[];
  picked: string | null;
  pick: (tripId: string) => void;
  /** 고른 여행 */
  option: ShareTrip | null;
  access: Access | undefined;
  /** 고른 여행에 쓸 토큰. 아직 없으면 null이다 */
  token: string | null;
  /** 토큰을 받는 중인 여행 id */
  issueFor: string | null;
  /** 여행 목록을 다시 받는다 */
  retryTrips: () => void;
  /** 토큰 받기가 실패한 뒤 다시 받는다 */
  retryIssue: () => void;
  /** 실시간 서버가 토큰을 거절했다. 만든 사람이면 한 번만 다시 받는다 */
  reject: (rejected: ShareTrip, rejectedToken: string) => void;
}

export function useShareTrip(): ShareTripChoice {
  const [trips, setTrips] = useState<TripsState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [accesses, setAccesses] = useState<ReadonlyMap<string, Access>>(
    new Map(),
  );

  useEffect(() => {
    let active = true;
    void loadShareTrips({
      storage: localStorage,
      now: Date.now,
      today: todayDate(),
      listMyTrips,
      getTrip,
      getParticipants,
    }).then((data) => {
      if (!active) {
        return;
      }
      if (data.trips.length === 0 && data.error !== null) {
        setTrips({ kind: "error", error: data.error });
        return;
      }
      setTrips({ kind: "ok", data });
      setPicked((current) => current ?? initialTripId(data.trips));
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  const options = trips.kind === "ok" ? trips.data.trips : [];
  const option = options.find(({ trip }) => trip.id === picked) ?? null;
  const tripId = option?.trip.id ?? null;
  const access = tripId === null ? undefined : accesses.get(tripId);
  const token =
    access === undefined
      ? (option?.token ?? null)
      : access.kind === "ok"
        ? access.token
        : null;
  const issueFor =
    option?.mine === true &&
    token === null &&
    (access === undefined || access.kind === "issue")
      ? tripId
      : null;

  const setAccess = (id: string, next: Access) =>
    setAccesses((current) => new Map(current).set(id, next));

  useEffect(() => {
    if (issueFor === null) {
      return;
    }
    let active = true;
    const finish = (next: Access) => {
      if (active) {
        setAccesses((current) => new Map(current).set(issueFor, next));
      }
    };
    issueShareToken(issueFor, {
      storage: localStorage,
      now: Date.now,
      issueOwnerToken,
    }).then(
      (issued) => finish({ kind: "ok", token: issued }),
      (error: unknown) => finish({ kind: "error", error }),
    );
    return () => {
      active = false;
    };
  }, [issueFor]);

  return {
    trips,
    options,
    picked,
    pick: setPicked,
    option,
    access,
    token,
    issueFor,
    retryTrips() {
      setTrips({ kind: "loading" });
      setAttempt((n) => n + 1);
    },
    retryIssue() {
      if (tripId !== null) {
        setAccess(tripId, { kind: "issue" });
      }
    },
    reject(rejected, rejectedToken) {
      const { id } = rejected.trip;
      const stored = readUsableToken(localStorage, id, Date.now());
      if (stored?.token === rejectedToken) {
        removeToken(localStorage, id);
      }
      setAccess(
        id,
        rejected.mine && accesses.get(id) === undefined
          ? { kind: "issue" }
          : { kind: "rejected" },
      );
    },
  };
}
