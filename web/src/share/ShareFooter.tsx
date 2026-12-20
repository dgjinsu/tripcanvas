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
import { useTripConnection } from "../realtime/useTripConnection";
import { rowTitle, rowToPin, type PasteRow } from "../tripMap/pasteReview";
import { createPinsStore, type Store } from "../tripMap/stores";
import { addState, type AddState } from "./addState";
import { otherNames, type ShareTrip } from "./shareTrips";

/** 이 화면이 쓴 변경의 출처. 되돌리기는 없다 */
const SHARE_ORIGIN = Symbol("share");
const NAMES_SHOWN = 3;

const NO_PINS: readonly Pin[] = [];
const EMPTY_PINS: Store<readonly Pin[]> = {
  subscribe: () => () => undefined,
  getSnapshot: () => NO_PINS,
};
const unsubscribed = () => () => undefined;
const alwaysUnsent = () => true;

/** 고른 여행에 연결해 후보를 넣는다. 서버가 받은 뒤에만 넣었다고 알린다 */
export function ShareFooter({
  option,
  token,
  row,
  result,
  delivered,
  onAdded,
  onDelivered,
  onRejected,
}: {
  option: ShareTrip;
  token: string;
  row: PasteRow | null;
  /** 이 화면에서 넣은 결과. 토큰을 새로 받아 다시 연결해도 부모가 지킨다 */
  result: CandidateResult | null;
  /** 넣은 핀을 서버가 받은 것을 한 번 봤다 */
  delivered: boolean;
  onAdded: (result: CandidateResult) => void;
  onDelivered: () => void;
  onRejected: () => void;
}) {
  const { trip } = option;
  const { state, connection } = useTripConnection(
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

  const meId = decodeParticipantToken(token)?.participantId ?? null;
  const placeId = row?.chosen?.placeId;
  const step = addState({
    row,
    result,
    delivered,
    connection: state,
    hasUnsent,
    pinIds,
    // 핀이 지워지면 pins가 바뀌어 다시 그린다. 지운 기록은 같은 트랜잭션에서 쓴다.
    deleted:
      connection !== null &&
      result !== null &&
      hasDeleteRecord(connection.doc, result.pinId),
    opensToEdit: !option.viewHere,
    alreadyPinned:
      placeId !== undefined &&
      pins.some((pin) => pin.kind === "kakao" && pin.kakao.placeId === placeId),
  });

  const handleDelivered = useEffectEvent(onDelivered);
  const done = step.kind === "done";
  useEffect(() => {
    if (done) {
      handleDelivered();
    }
  }, [done]);

  const handleAdd = () => {
    const pin = row === null ? null : rowToPin(row);
    if (connection === null || row === null || pin === null || meId === null) {
      return;
    }
    try {
      const [added] = addCandidates(connection.doc, [pin], {
        participantId: meId,
        origin: SHARE_ORIGIN,
      });
      if (added !== undefined) {
        onAdded(added);
      }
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
      {step.kind === "done" && (
        <>
          <Notice tone="ok">
            “{row?.chosen?.name ?? (row ? rowTitle(row) : trip.title)}” 후보를{" "}
            {trip.title}에 넣었어요.
          </Notice>
          {tripLink}
        </>
      )}
      {step.kind === "exists" && (
        <>
          <Notice>이미 있어요. 이 장소는 여행에 들어 있어요.</Notice>
          {tripLink}
        </>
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
      {(step.kind === "wait" ||
        step.kind === "ready" ||
        step.kind === "sending") && (
        <>
          <button
            type="button"
            className="btn primary large"
            disabled={step.kind !== "ready"}
            onClick={handleAdd}
          >
            {step.kind === "sending" ? "보내는 중이에요" : "후보로 넣기"}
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

function hint(step: AddState, names: readonly string[]): string {
  if (step.kind === "sending") {
    return "다 보낼 때까지 잠깐 기다려 주세요.";
  }
  if (step.kind === "wait") {
    switch (step.reason) {
      case "place":
        return "찾은 위치가 정해지면 넣을 수 있어요.";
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
