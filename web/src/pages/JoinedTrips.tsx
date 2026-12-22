import { useEffect, useMemo, useState } from "react";
import { isApiError } from "../api/client";
import {
  getParticipants,
  getTrip,
  type Participant,
  type Trip,
} from "../api/endpoints";
import { listUsableTokens, removeToken } from "../auth/tokenStorage";
import { forgetSavedTrip } from "../offline/savedTrips";
import { groupTrips } from "../trip/tripList";
import { TripSections } from "./TripCard";

interface JoinedTrip extends Trip {
  participants: Participant[];
}

/**
 * 이 기기에 토큰이 있는 여행. 초대 링크로 들어온 사람에게도 목록이 생긴다.
 * 여행 정보와 참여자는 그 여행의 토큰으로 받는다. 받지 못한 여행은 보여 주지 않는다.
 * 서버가 토큰을 거절하거나 여행이 없으면 그 토큰을 지운다.
 */
export function JoinedTrips({
  title,
  exclude,
  onLoaded,
  main = false,
}: {
  title: string;
  /** 이미 다른 목록에 있는 여행 id(내가 만든 여행) */
  exclude?: ReadonlySet<string>;
  /** 다 받으면 보여 줄 여행 수를 알린다 */
  onLoaded?: (count: number) => void;
  /** 화면에서 맨 먼저 나오는 목록이면 제목을 크게 쓴다 */
  main?: boolean;
}) {
  const [trips, setTrips] = useState<JoinedTrip[]>([]);

  useEffect(() => {
    let active = true;
    const stored = listUsableTokens(localStorage, Date.now()).filter(
      ({ tripId }) => !exclude?.has(tripId),
    );
    void Promise.all(
      stored.map(({ tripId, stored: { token } }) =>
        Promise.all([getTrip(tripId, token), getParticipants(tripId, token)])
          .then(([trip, participants]): JoinedTrip => ({
            ...trip,
            // 나간 사람과 내보낸 사람은 카드에 그리지 않는다. 그 색을 새 사람이 쓸 수 있다(결정 0091).
            participants: participants.filter((p) => p.removed !== true),
          }))
          .catch((error: unknown) => {
            if (isApiError(error, 401) || isApiError(error, 404)) {
              removeToken(localStorage, tripId);
              forgetSavedTrip(localStorage, tripId);
            }
            return null;
          }),
      ),
    ).then((loaded) => {
      if (active) {
        const found = loaded.filter((trip) => trip !== null);
        setTrips(found);
        onLoaded?.(found.length);
      }
    });
    return () => {
      active = false;
    };
  }, [exclude, onLoaded]);

  // 오늘은 여행마다 그 여행지의 시간대로 센다(결정 0095). 화면을 연 때로 센다.
  const [now] = useState(() => Date.now());
  const shown = useMemo(
    () =>
      groupTrips(
        trips.filter((trip) => !exclude?.has(trip.id)),
        now,
      ),
    [trips, exclude, now],
  );
  if (shown.upcoming.length + shown.past.length + shown.archived.length === 0) {
    return null;
  }
  return (
    <section className="joined-trips" aria-label={title}>
      {main ? (
        <h1 className="page-title">{title}</h1>
      ) : (
        <h2 className="section-title">{title}</h2>
      )}
      <TripSections
        trips={shown}
        now={now}
        label={title}
        nested={!main}
        card={(trip) => ({ participants: trip.participants })}
      />
    </section>
  );
}
