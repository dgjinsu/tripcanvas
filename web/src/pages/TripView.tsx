import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { isApiError, NETWORK_ERROR_STATUS } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import {
  archiveTrip,
  closeInvite,
  createTrip,
  deleteTrip,
  getInviteCodes,
  removeParticipant,
  renewInvite,
  getParticipants,
  getTrip,
  unarchiveTrip,
  updateTrip,
  type InviteCodes,
  type Participant,
  type Trip,
} from "../api/endpoints";
import type { ParticipantClaims, Role } from "../auth/participantToken";
import { Loading, Notice, TopBar } from "../components/ui";
import { forgetJoinedTrip } from "../offline/forgetJoinedTrip";
import {
  forgetSavedTrip,
  readSavedTrip,
  saveTrip,
} from "../offline/savedTrips";
import type { MapLoader } from "../map/mapView";
import { grayOutGone } from "../trip/participants";
import {
  announceTripRevision,
  hasNewTripRevision,
  remoteTripRevisions,
} from "../presence/awareness";
import { createTripUndo } from "../collab/undo";
import { useTripConnection } from "../realtime/useTripConnection";
import { tripCountry } from "../trip/countries";
import type { TripFormValues } from "../trip/tripForm";
import { createTripRefresher, type TripRefresher } from "../trip/tripRefresh";
import { TripMapScreen } from "../tripMap/TripMapScreen";
import type { LeaveFlow, OwnerTools } from "../tripMap/tripManage";
import { copyTrip } from "../tripCopy/copyTrip";
import {
  applyPendingCopy,
  clearPendingCopy,
  hasPendingCopy,
} from "../tripCopy/pendingCopy";
import { NotFoundPage } from "./NotFoundPage";

type Loaded<T> =
  | { status: "loading" }
  /** `saved`면 서버에 닿지 못해 이 기기의 저장본으로 열었다(결정 0077) */
  | { status: "ok"; data: T; saved: boolean }
  | { status: "error"; message: string }
  /** 토큰은 맞지만 여행이 지워졌다. */
  | { status: "notFound" };

interface TripData {
  trip: Trip;
  participants: Participant[];
}

/** 참여자 목록과 그 목록을 받으러 보낸 요청의 차례. 차례는 보낼 때 정한다 */
interface NewestParticipants {
  seq: number;
  list: Participant[];
}

/**
 * 늦게 보낸 요청이 받은 목록만 남기고, 남은 목록을 돌려준다.
 * 첫 로드와 다시 받기는 따로 받는다. 먼저 보낸 첫 로드의 답이 늦게 와도 다시 받은 목록을 덮지 않는다.
 */
function keepNewest(
  newest: { current: NewestParticipants | null },
  seq: number,
  list: Participant[],
): Participant[] {
  if (newest.current === null || seq > newest.current.seq) {
    newest.current = { seq, list };
  }
  return newest.current.list;
}

/** 나가기 응답을 잃은 뒤 토큰 거절을 나간 증거로 보는 시간. 서버는 커밋하고 몇 ms 안에 연결을 닫는다 */
const LEAVE_WAIT_MS = 10_000;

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
  const navigate = useNavigate();
  // 알림을 누르면 `?pin=`으로 그 장소를 연다(결정 0092). 연 뒤에는 주소에서 지운다.
  const [searchParams, setSearchParams] = useSearchParams();
  const openPinId = searchParams.get("pin");
  const clearOpenPin = useCallback(() => {
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete("pin");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);
  // 이 시각(밀리초)까지 토큰이 거절되면 여행에서 나간 것으로 본다(결정 0085).
  // 서버가 나가기 응답보다 연결 닫기를 먼저 보내거나 응답을 잃어도, 입장 화면이 아니라 첫 화면으로 가고 이 기기의 여행을 지운다.
  // 나가기를 부르는 동안은 끝이 없고, 응답을 잃으면 그 뒤 잠깐만 기다린다. 나중에 토큰이 만료돼 거절되는 것과 섞지 않는다.
  const leavingUntil = useRef(0);
  const left = useRef(false);
  const finishLeaving = useCallback(() => {
    if (left.current) {
      return;
    }
    left.current = true;
    forgetJoinedTrip(tripId);
    void navigate("/", { replace: true });
  }, [tripId, navigate]);
  const rejectToken = useCallback(() => {
    if (Date.now() < leavingUntil.current) {
      finishLeaving();
      return;
    }
    onTokenRejected(token);
  }, [onTokenRejected, token, finishLeaving]);
  // 기기 저장은 편집 권한일 때만 한다. 보기 연결은 서버가 변경을 받지 않기 때문이다.
  // 복사해서 만든 여행이면 문서를 열자마자 둔 복사본을 넣는다(결정 0079). 같은 바이트라 여러 번 넣어도 한 번만 들어간다.
  const { state, connection } = useTripConnection(
    tripId,
    token,
    claims.role === "EDIT",
    rejectToken,
    false,
    (doc) => applyPendingCopy(localStorage, tripId, doc),
  );

  // 되돌리기는 문서 하나에 하나다. 나라가 바뀌어 지도 화면을 새로 만들어도 같은 것을 넘겨 단계를 잇는다(결정 0088).
  // 따로 치우지 않는다. 연결을 닫으면 문서가 없어지고 그때 함께 없어진다.
  const undo = useMemo(
    () => (connection === null ? null : createTripUndo(connection.doc)),
    [connection],
  );

  // 서버가 받았으면 둔 복사본을 지운다. 그전에는 남겨 두고 문서를 열 때마다 다시 넣는다.
  // 기기 저장본(localLoaded)은 믿지 않는다. y-indexeddb는 처음 저장이 실패해도 다 읽었다고 알린다.
  useEffect(() => {
    if (connection === null || !hasPendingCopy(localStorage, tripId)) {
      return;
    }
    const check = () => {
      if (state.status === "synced" && !connection.hasUnsent()) {
        clearPendingCopy(localStorage, tripId);
      }
    };
    check();
    return connection.subscribeUnsent(check);
  }, [connection, state, tripId]);
  const [data, setData] = useState<Loaded<TripData>>({ status: "loading" });
  const [invites, setInvites] = useState<InviteCodes | null>(null);
  const [attempt, setAttempt] = useState(0);
  // 참여자 목록을 받으러 보낸 요청의 차례와, 가장 늦게 보낸 요청이 받은 목록이다(keepNewest).
  // 첫 로드가 끝나기 전에 누가 나가 알림이 와도 그 알림으로 받은 목록을 쓴다.
  const participantsSeq = useRef(0);
  const newestParticipants = useRef<NewestParticipants | null>(null);
  // 다시 받기가 실패해 목록이 낡았을 수 있다. 화면으로 돌아오거나 인터넷이 돌아오면 다시 받는다.
  const participantsStale = useRef(false);

  useEffect(() => {
    let active = true;
    const seq = ++participantsSeq.current;
    Promise.all([getTrip(tripId, token), getParticipants(tripId, token)]).then(
      ([trip, participants]) =>
        active &&
        setData({
          status: "ok",
          data: {
            trip,
            participants: keepNewest(
              newestParticipants,
              seq,
              grayOutGone(participants),
            ),
          },
          saved: false,
        }),
      (error: unknown) => {
        if (!active) {
          return;
        }
        // 인터넷이 없으면 이 기기에 둔 여행 정보로 연다. 토큰이 만료됐어도 끊긴 동안은 보여 준다.
        if (isApiError(error, NETWORK_ERROR_STATUS)) {
          const saved = readSavedTrip(localStorage, tripId);
          if (saved !== null) {
            const { trip, participants } = saved;
            setData({
              status: "ok",
              data: {
                trip,
                // 그사이 다시 받은 목록이 있으면 저장본보다 새것이다.
                participants:
                  newestParticipants.current?.list ?? grayOutGone(participants),
              },
              saved: true,
            });
            return;
          }
        }
        if (isApiError(error, 401)) {
          rejectToken();
          return;
        }
        if (isApiError(error, 404)) {
          forgetSavedTrip(localStorage, tripId);
          setData({ status: "notFound" });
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
  // 나간 사람과 내보낸 사람은 회색으로 바꿔 둔다. 그 색을 새 사람이 쓸 수 있다(결정 0091).
  // 받는 중에 온 요청은 버리지 않고 끝난 뒤 한 번 더 받는다. 그사이 온 요청은 그 한 번으로 묶는다.
  // 실패하면 거절해서 부른 쪽이 다음에 다시 묻게 한다. 지금 목록은 그대로 쓴다.
  // 실패했다고 적어 두고 화면 복귀와 인터넷 복귀 때도 다시 받는다. 알림은 한 번만 오기 때문이다.
  // 첫 로드가 끝나기 전에 받은 목록은 버리지 않는다. 첫 로드가 끝나면 그 목록을 쓴다(keepNewest).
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
        const seq = ++participantsSeq.current;
        return getParticipants(tripId, token).then((participants) =>
          keepNewest(newestParticipants, seq, grayOutGone(participants)),
        );
      })
      .then(
        (participants) => {
          participantsStale.current = false;
          setData((current) =>
            current.status === "ok"
              ? { ...current, data: { ...current.data, participants } }
              : current,
          );
        },
        (error: unknown) => {
          participantsStale.current = true;
          throw error;
        },
      );
    queuedRefresh.current = next;
    lastRefresh.current = next;
    return next;
  }, [tripId, token]);

  // 여행 정보는 문서가 아니라 API 서버에 있다(결정 0033). 고친 기기가 접속 상태로 알리면 다시 받는다.
  // 알림을 놓쳤을 수도 있으니 화면으로 돌아올 때와 서버와 문서를 다시 맞출 때도 다시 받는다.
  // 2초에 한 번으로 묶고, 마지막 요청의 응답만 쓴다. 실패하면 지금 값을 그대로 쓴다.
  // 이펙트가 만들고 치운다. 아래 이펙트들보다 먼저 선언해 먼저 돈다.
  const refresher = useRef<TripRefresher<Trip> | null>(null);
  useEffect(() => {
    const next = createTripRefresher<Trip>({
      load: () => getTrip(tripId, token),
      apply: (trip) =>
        setData((current) =>
          current.status === "ok"
            ? { ...current, data: { ...current.data, trip } }
            : current,
        ),
      onError: (error) => {
        if (isApiError(error, 401)) {
          rejectToken();
        }
      },
    });
    refresher.current = next;
    return () => {
      next.dispose();
      refresher.current = null;
    };
  }, [tripId, token, rejectToken]);
  const refreshTrip = useCallback(() => refresher.current?.request(), []);

  // 끊겼다 다시 맞추면 그사이 고친 기기가 나갔을 수 있다. 그 기기의 알림은 오지 않는다.
  const synced = state.status === "synced";

  // 서버에서 받은 여행 정보는 바뀔 때마다 이 기기에 둔다. 다음에 끊긴 채로 열 때 쓴다(결정 0077).
  useEffect(() => {
    if (data.status === "ok" && !data.saved) {
      saveTrip(localStorage, data.data, Date.now());
    }
  }, [data]);

  // 저장본으로 열었으면 인터넷이 돌아오거나 실시간 서버와 맞췄을 때 처음부터 다시 받는다.
  // 받는 동안은 저장본을 그대로 보여 준다. 다시 실패해도 값이 바뀌지 않아 되풀이하지 않는다.
  const openedSaved = data.status === "ok" && data.saved;
  useEffect(() => {
    if (!openedSaved) {
      return;
    }
    const retry = () => setAttempt((n) => n + 1);
    if (synced) {
      retry();
    }
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [openedSaved, synced]);
  // 끊긴 사이 누가 나갔을 수 있다. 그때 서버가 보낸 알림은 받지 못했다. 참여자 목록도 다시 받는다(결정 0085).
  useEffect(() => {
    if (synced) {
      refreshTrip();
      refreshParticipants().catch(() => undefined);
    }
  }, [synced, refreshTrip, refreshParticipants]);

  const awareness = connection?.awareness ?? null;
  useEffect(() => {
    if (awareness === null) {
      return;
    }
    let seen = remoteTripRevisions(awareness.getStates(), awareness.clientID);
    const onChange = () => {
      const current = remoteTripRevisions(
        awareness.getStates(),
        awareness.clientID,
      );
      const revised = hasNewTripRevision(seen, current);
      seen = current;
      if (revised) {
        refreshTrip();
      }
    };
    awareness.on("change", onChange);
    return () => awareness.off("change", onChange);
  }, [awareness, refreshTrip]);

  // 누가 나갔거나 내보내지면 실시간 서버가 알린다(결정 0091). 참여자 목록을 다시 받는다.
  // 남의 기기가 접속 상태에서 빠지는 것으로는 받지 않는다. 탭을 닫거나 잠깐 끊겨도 빠지기 때문이다.
  useEffect(
    () =>
      connection?.subscribeNotices((notice) => {
        if (notice === "participants") {
          refreshParticipants().catch(() => undefined);
        }
      }),
    [connection, refreshParticipants],
  );

  // 참여자 목록 다시 받기가 실패했으면 화면으로 돌아올 때와 인터넷이 돌아올 때 다시 받는다.
  useEffect(() => {
    const retryParticipants = () => {
      if (participantsStale.current) {
        refreshParticipants().catch(() => undefined);
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refreshTrip();
        retryParticipants();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", retryParticipants);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", retryParticipants);
    };
  }, [refreshTrip, refreshParticipants]);

  // 만든 사람의 여행 관리(결정 0036). 초대 코드를 받았으면 만든 사람이다.
  const owner = useMemo<OwnerTools | null>(() => {
    if (invites === null) {
      return null;
    }
    return {
      invites,
      renewInvite: async (role: Role) => {
        setInvites(await renewInvite(tripId, role));
      },
      closeInvite: async (role: Role) => {
        setInvites(await closeInvite(tripId, role));
      },
      removeParticipant: async (participantId: string) => {
        try {
          await removeParticipant(tripId, participantId);
        } catch (error) {
          // 이미 스스로 나간 사람이면 404다(결정 0085). 목록을 다시 받아 그 줄을 뺀다.
          if (isApiError(error, 404)) {
            await refreshParticipants().catch(() => undefined);
          }
          throw error;
        }
        // 다른 기기에는 실시간 서버가 알린다(결정 0091).
        // 목록을 받지 못해도 내보내기는 끝났다. 다음에 다시 받는다.
        await refreshParticipants().catch(() => undefined);
      },
      setArchived: async (archived: boolean) => {
        const trip = await (archived ? archiveTrip : unarchiveTrip)(tripId);
        // 되돌린 여행은 응답에 archivedAt이 없다. 그대로 쓰면 보관하지 않은 여행이다.
        refresher.current?.saved(trip);
        // 다른 기기의 목록과 설정도 다시 받게 한다.
        if (awareness !== null) {
          announceTripRevision(awareness, Date.now());
        }
      },
      deleteTrip: async () => {
        await deleteTrip(tripId);
        // 이 기기에 남은 입장 정보도 지운다. 여행이 없어서 다시 쓸 수 없다.
        forgetJoinedTrip(tripId);
        void navigate("/", { replace: true });
      },
      copyTrip: async (doc, values) => {
        const created = await copyTrip(doc, values, {
          loadSourceTrip: () => getTrip(tripId, token),
          createTrip,
          storage: localStorage,
        });
        void navigate(`/trips/${created.trip.id}`);
      },
    };
  }, [invites, tripId, token, refreshParticipants, navigate, awareness]);

  // 여행에서 나가기(결정 0085). 나가면 이 기기의 여행을 지우고 첫 화면으로 간다.
  // 다른 기기에는 실시간 서버가 알린다(결정 0091). 서버는 이 기기의 연결을 먼저 닫는다.
  // 편집 권한이면 서버에 보내지 못한 변경이 없을 때만 나간다. 나가면 기기 저장본을 지우기 때문이다.
  const editor = claims.role === "EDIT";
  const runLeave = useCallback(
    async (callApi: () => Promise<void>) => {
      leavingUntil.current = Infinity;
      try {
        await callApi();
      } catch (error) {
        // 닿지 못했거나 5xx면 나갔을 수 있다. 서버가 연결을 닫는 데 넉넉한 만큼만 거절을 더 기다린다.
        // 서버가 답한 다른 실패면 나가지 않았다.
        const unknown =
          isApiError(error) &&
          (error.status === NETWORK_ERROR_STATUS || error.status >= 500);
        leavingUntil.current = unknown ? Date.now() + LEAVE_WAIT_MS : 0;
        // 토큰이 만료됐거나 거절됐다. 나가지 않았으니 여느 때처럼 토큰을 다시 찾는다.
        if (isApiError(error, 401)) {
          onTokenRejected(token);
          return;
        }
        throw error;
      }
      finishLeaving();
    },
    [finishLeaving, onTokenRejected, token],
  );
  const leave = useMemo<LeaveFlow | undefined>(
    () =>
      connection === null
        ? undefined
        : {
            run: runLeave,
            hasUnsent: () => editor && (!synced || connection.hasUnsent()),
            subscribeUnsent: connection.subscribeUnsent,
          },
    [connection, editor, synced, runLeave],
  );

  const saveTripInfo = useCallback(
    async (values: TripFormValues) => {
      const trip = await updateTrip(tripId, token, values);
      refresher.current?.saved(trip);
      if (awareness !== null) {
        announceTripRevision(awareness, Date.now());
      }
    },
    [tripId, token, awareness],
  );

  // 쓰기 막기는 서버의 읽기 전용 표시만 믿지 않는다. 인증 응답 전에는 false라서 토큰의 권한으로도 본다.
  const readOnly = claims.role === "VIEW" || state.readOnly;

  if (data.status === "notFound") {
    return <NotFoundPage />;
  }
  if (data.status === "ok" && connection !== null) {
    return (
      <TripMapScreen
        // 나라가 바뀌면 지도, 검색, 핀 다시 찾기가 통째로 바뀐다. 화면을 새로 만든다(결정 0088).
        // 되돌리기는 위의 undo로 잇는다. 쓰다 만 글과 열어 둔 패널은 사라진다.
        key={tripCountry(data.data.trip)}
        trip={data.data.trip}
        participants={data.data.participants}
        meId={claims.participantId}
        token={token}
        readOnly={readOnly}
        connection={connection}
        state={state}
        owner={owner}
        offline={data.saved}
        onUnknownParticipant={refreshParticipants}
        leave={leave}
        openPinId={openPinId}
        onOpenPinDone={clearOpenPin}
        {...(data.saved ? {} : { onSaveTrip: saveTripInfo })}
        {...(loadMap ? { loadMap } : {})}
        {...(undo ? { undo } : {})}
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
