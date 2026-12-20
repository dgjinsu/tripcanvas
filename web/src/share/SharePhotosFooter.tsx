import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Link } from "react-router";
import { decodeParticipantToken } from "../auth/participantToken";
import { addCandidates, type CandidateResult } from "../collab/candidates";
import { hasDeleteRecord } from "../collab/deletedPins";
import type { Pin } from "../collab/pins";
import { Notice } from "../components/ui";
import {
  isPhotoRowReady,
  photoRowToPin,
  type PhotoState,
} from "../photos/photoReview";
import { useTripConnection } from "../realtime/useTripConnection";
import { createPinsStore, type Store } from "../tripMap/stores";
import { photoAddState, type PhotoAddState } from "./photoAddState";
import { otherNames, type ShareTrip } from "./shareTrips";

/** 이 화면이 쓴 변경의 출처. 되돌리기는 없다 */
const SHARE_PHOTOS_ORIGIN = Symbol("share-photos");
const NAMES_SHOWN = 3;

const NO_PINS: readonly Pin[] = [];
const EMPTY_PINS: Store<readonly Pin[]> = {
  subscribe: () => () => undefined,
  getSnapshot: () => NO_PINS,
};
const unsubscribed = () => () => undefined;
const alwaysUnsent = () => true;

/** 넣었지만 서버가 받은 것을 아직 보지 못한 줄 */
export interface PendingPhotos {
  keys: readonly string[];
  results: readonly CandidateResult[];
}

/** 고른 여행에 연결해 사진으로 찾은 곳을 넣는다. 서버가 받은 뒤에만 넣었다고 알린다(결정 0083) */
export function SharePhotosFooter({
  option,
  token,
  state,
  pending,
  doneCount,
  onAdded,
  onDelivered,
  onDocPins,
  onRejected,
}: {
  option: ShareTrip;
  token: string;
  state: PhotoState;
  /** 토큰을 새로 받아 다시 연결해도 부모가 지킨다 */
  pending: PendingPhotos | null;
  /** 이 화면에서 넣었고 서버가 받은 곳의 수 */
  doneCount: number;
  onAdded: (pending: PendingPhotos) => void;
  /** 서버가 받았다. `present`는 그때 문서에 있는 넣은 핀 수다. 남이 그사이 지운 것은 빠진다 */
  onDelivered: (present: number) => void;
  /** 이 연결의 문서에 있는 핀 id. 확인 목록이 넣은 줄이 지금도 있는지 본다 */
  onDocPins: (pinIds: ReadonlySet<string>) => void;
  onRejected: () => void;
}) {
  const { trip } = option;
  const { state: connectionState, connection } = useTripConnection(
    trip.id,
    token,
    true,
    onRejected,
    // hasUnsent를 믿으려면 기기 저장본을 먼저 읽어야 한다.
    true,
  );
  const hasUnsent = useSyncExternalStore(
    connection?.subscribeUnsent ?? unsubscribed,
    connection?.hasUnsent ?? alwaysUnsent,
  );
  const pinsStore = useMemo(
    (): Store<readonly Pin[]> =>
      connection === null ? EMPTY_PINS : createPinsStore(connection.doc),
    [connection],
  );
  const pins = useSyncExternalStore(pinsStore.subscribe, pinsStore.getSnapshot);
  const pinIds = useMemo(() => new Set(pins.map((pin) => pin.id)), [pins]);
  const [failed, setFailed] = useState(false);
  const pendingIds = useMemo(
    () => pending?.results.map((result) => result.pinId) ?? null,
    [pending],
  );
  // 핀이 지워지면 pins가 바뀌어 다시 그리고 다시 센다. 지운 기록은 같은 트랜잭션에서 쓴다.
  const deleted = new Set(
    connection === null || pendingIds === null
      ? []
      : pendingIds.filter((pinId) => hasDeleteRecord(connection.doc, pinId)),
  );

  const handleDocPins = useEffectEvent(onDocPins);
  useEffect(() => {
    handleDocPins(pinIds);
  }, [pinIds]);

  const meId = decodeParticipantToken(token)?.participantId ?? null;
  const ready = state.rows.filter(isPhotoRowReady);
  /** 이 화면에서 넣은 줄이 있다. 남이 지워 문서에 없어도 넣기는 끝났다 */
  const anyAdded = state.rows.some((row) => row.result !== null);
  const step = photoAddState({
    ready: ready.length,
    pending: pendingIds,
    connection: connectionState,
    hasUnsent,
    pinIds,
    deleted,
    opensToEdit: !option.viewHere,
  });

  const handleDelivered = useEffectEvent(() =>
    onDelivered(pendingIds?.filter((pinId) => pinIds.has(pinId)).length ?? 0),
  );
  const done = step.kind === "done";
  useEffect(() => {
    if (done) {
      handleDelivered();
    }
  }, [done]);

  const handleAdd = () => {
    if (connection === null || meId === null || ready.length === 0) {
      return;
    }
    try {
      const results = addCandidates(connection.doc, ready.map(photoRowToPin), {
        participantId: meId,
        origin: SHARE_PHOTOS_ORIGIN,
      });
      setFailed(false);
      onAdded({ keys: ready.map((row) => row.key), results });
    } catch (error) {
      // 값이 잘못되면 addCandidates가 아무것도 쓰지 않고 던진다.
      console.error("후보를 넣지 못했다", error);
      setFailed(true);
    }
  };

  const tripLink = (
    <Link to={`/trips/${trip.id}`} className="btn primary large" replace>
      여행으로 가기
    </Link>
  );

  return (
    <footer className="share-foot">
      {failed && (
        <Notice tone="danger">후보를 넣지 못했어요. 다시 공유해 주세요.</Notice>
      )}
      {doneCount > 0 && step.kind !== "sending" && step.kind !== "offline" && (
        <Notice tone="ok">
          {doneCount}곳을 {trip.title}의 후보로 넣었어요.
        </Notice>
      )}
      {step.kind === "offline" && (
        <>
          <Notice tone="warn">
            <span>
              {step.savedHere
                ? "연결이 끊겨 아직 보내지 못했어요. 이 기기에 남아 있고, 여행을 열면 보내요."
                : "연결이 끊겨 아직 보내지 못했어요. 이 화면을 닫지 말아 주세요."}
            </span>
            <button
              type="button"
              className="btn small"
              onClick={() => connection?.reconnect()}
            >
              지금 연결
            </button>
          </Notice>
          {step.savedHere && tripLink}
        </>
      )}
      {step.kind === "done" && tripLink}
      {step.kind === "wait" && step.reason === "pick" && anyAdded
        ? tripLink
        : (step.kind === "wait" ||
            step.kind === "ready" ||
            step.kind === "sending") && (
            <>
              <button
                type="button"
                className="btn primary large"
                disabled={step.kind !== "ready"}
                onClick={handleAdd}
              >
                {step.kind === "sending"
                  ? "보내는 중이에요"
                  : step.kind === "ready"
                    ? `${step.count}곳을 후보로 넣기`
                    : "후보로 넣기"}
              </button>
              <p className="faint center" role="status">
                {hint(step, otherNames(option, meId))}
              </p>
              {step.kind === "wait" && step.reason === "disconnected" && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => connection?.reconnect()}
                >
                  지금 연결
                </button>
              )}
            </>
          )}
    </footer>
  );
}

function hint(step: PhotoAddState, names: readonly string[]): string {
  if (step.kind === "sending") {
    return "다 보낼 때까지 잠깐 기다려 주세요.";
  }
  if (step.kind === "wait") {
    switch (step.reason) {
      case "pick":
        return "넣을 곳을 골라 주세요.";
      case "connecting":
        return "여행에 연결하는 중이에요.";
      case "disconnected":
        return "여행에 연결하지 못했어요. 연결되면 넣을 수 있어요.";
      case "readOnly":
        return "보기 권한으로는 후보를 넣을 수 없어요.";
    }
  }
  if (names.length === 0) {
    return "넣으면 여행의 후보에 바로 보여요.";
  }
  const shown = names.slice(0, NAMES_SHOWN).join(", ");
  const rest = names.length - NAMES_SHOWN;
  return `넣으면 ${shown}${rest > 0 ? ` 외 ${rest}명` : ""} 화면에도 바로 보여요.`;
}
