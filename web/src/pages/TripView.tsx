import { useCallback, useEffect, useRef, useState } from "react";
import { isApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import {
  getInviteCodes,
  getParticipants,
  getTrip,
  type InviteCodes,
  type Participant,
  type Trip,
} from "../api/endpoints";
import type { ParticipantClaims } from "../auth/participantToken";
import { Loading, Notice, TopBar } from "../components/ui";
import type { MapLoader } from "../map/mapView";
import { useTripConnection } from "../realtime/useTripConnection";
import { TripMapScreen } from "../tripMap/TripMapScreen";

type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "error"; message: string };

interface TripData {
  trip: Trip;
  participants: Participant[];
}

/** 여행 화면. 여행 정보와 참여자를 받고 여행 문서에 연결한 뒤 지도 화면을 띄운다. */
export function TripView({
  tripId,
  token,
  claims,
  onTokenRejected,
  loadMap,
}: {
  tripId: string;
  token: string;
  claims: ParticipantClaims;
  /** 서버가 이 토큰을 거절했다. 어떤 토큰인지 함께 알린다. */
  onTokenRejected: (token: string) => void;
  /** 테스트는 가짜 지도를 넘긴다 */
  loadMap?: MapLoader;
}) {
  const rejectToken = useCallback(
    () => onTokenRejected(token),
    [onTokenRejected, token],
  );
  // 기기 저장은 편집 권한일 때만 한다. 보기 연결은 서버가 변경을 받지 않기 때문이다.
  const { state, connection } = useTripConnection(
    tripId,
    token,
    claims.role === "EDIT",
    rejectToken,
  );
  const [data, setData] = useState<Loaded<TripData>>({ status: "loading" });
  const [invites, setInvites] = useState<InviteCodes | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([getTrip(tripId, token), getParticipants(tripId, token)]).then(
      ([trip, participants]) =>
        active && setData({ status: "ok", data: { trip, participants } }),
      (error: unknown) => {
        if (!active) {
          return;
        }
        if (isApiError(error, 401)) {
          rejectToken();
          return;
        }
        setData({ status: "error", message: errorMessage(error, "trip") });
      },
    );
    return () => {
      active = false;
    };
  }, [tripId, token, attempt, rejectToken]);

  useEffect(() => {
    let active = true;
    // 초대 코드는 만든 사람의 세션으로만 받는다. 손님이면 401이나 403이라 링크 칸을 숨긴다.
    getInviteCodes(tripId).then(
      (codes) => active && setInvites(codes),
      () => active && setInvites(null),
    );
    return () => {
      active = false;
    };
  }, [tripId]);

  // 목록에 없는 참여자를 만나면 목록을 다시 받는다(결정 0008).
  // 받는 중에 온 요청은 버리지 않고 끝난 뒤 한 번 더 받는다. 그사이 온 요청은 그 한 번으로 묶는다.
  // 실패하면 거절해서 부른 쪽이 다음에 다시 묻게 한다. 지금 목록은 그대로 쓴다.
  const lastRefresh = useRef<Promise<void>>(Promise.resolve());
  const queuedRefresh = useRef<Promise<void> | null>(null);
  const refreshParticipants = useCallback((): Promise<void> => {
    if (queuedRefresh.current) {
      return queuedRefresh.current;
    }
    const next = lastRefresh.current
      .catch(() => undefined)
      .then(() => {
        queuedRefresh.current = null;
        return getParticipants(tripId, token);
      })
      .then((participants) =>
        setData((current) =>
          current.status === "ok"
            ? { status: "ok", data: { ...current.data, participants } }
            : current,
        ),
      );
    queuedRefresh.current = next;
    lastRefresh.current = next;
    return next;
  }, [tripId, token]);

  // 쓰기 막기는 서버의 읽기 전용 표시만 믿지 않는다. 인증 응답 전에는 false라서 토큰의 권한으로도 본다.
  const readOnly = claims.role === "VIEW" || state.readOnly;

  if (data.status === "ok" && connection !== null) {
    return (
      <TripMapScreen
        trip={data.data.trip}
        participants={data.data.participants}
        meId={claims.participantId}
        token={token}
        readOnly={readOnly}
        connection={connection}
        state={state}
        invites={invites}
        onUnknownParticipant={refreshParticipants}
        {...(loadMap ? { loadMap } : {})}
      />
    );
  }

  return (
    <div className="page">
      <TopBar />
      <main className="content">
        {data.status === "error" ? (
          <Notice tone="warn">
            <span>{data.message}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setData({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        ) : (
          <Loading label="여행 정보를 불러오는 중이에요." />
        )}
      </main>
    </div>
  );
}
