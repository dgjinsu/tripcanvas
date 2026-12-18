import { useEffect, useState } from "react";
import { errorMessage } from "../api/errorMessages";
import {
  createTrip,
  getTrip,
  issueOwnerToken,
  type CreatedTrip,
  type Trip,
} from "../api/endpoints";
import { readUsableToken, removeToken, saveToken } from "../auth/tokenStorage";
import { useTripConnection } from "../realtime/useTripConnection";
import { copyTrip } from "./copyTrip";
import { CopyTripDialog, type CopySource } from "./CopyTripDialog";

type TokenState =
  | { status: "loading" }
  | { status: "ok"; token: string }
  | { status: "error"; message: string };

/**
 * 내 여행 목록의 카드에서 연 복사(결정 0079). 그 여행의 문서에 따로 연결해 서버와 맞춘 뒤 복사한다.
 * 목록의 여행은 예전에 받은 값이라, 맞춘 뒤 여행을 다시 받아 그 기간으로 폼과 안내를 띄운다.
 * 토큰은 이 기기에 쓸 수 있는 것을 먼저 쓰고, 없으면 만든 사람의 세션으로 받는다.
 */
export function ListCopyDialog({
  trip,
  onClose,
  onCopied,
}: {
  trip: Trip;
  onClose: () => void;
  onCopied: (created: CreatedTrip) => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [token, setToken] = useState<TokenState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    const stored = readUsableToken(localStorage, trip.id, Date.now());
    if (stored !== null && attempt === 0) {
      queueMicrotask(() => {
        if (active) {
          setToken({ status: "ok", token: stored.token });
        }
      });
    } else {
      issueOwnerToken(trip.id).then(
        (issued) => {
          saveToken(localStorage, trip.id, issued);
          if (active) {
            setToken({ status: "ok", token: issued });
          }
        },
        (error: unknown) =>
          active &&
          setToken({ status: "error", message: errorMessage(error, "trip") }),
      );
    }
    return () => {
      active = false;
    };
  }, [trip.id, attempt]);

  if (token.status !== "ok") {
    return (
      <CopyTripDialog
        trip={trip}
        source={token}
        onClose={onClose}
        onCopy={() => Promise.resolve()}
      />
    );
  }
  return (
    <ConnectedCopyDialog
      key={token.token}
      trip={trip}
      token={token.token}
      onRejected={() => {
        // 저장된 토큰이 거절됐으면 지우고 세션으로 한 번 더 받는다.
        removeToken(localStorage, trip.id);
        if (attempt === 0) {
          setToken({ status: "loading" });
          setAttempt(1);
        } else {
          setToken({
            status: "error",
            message: "여행에 들어가지 못했어요. 잠시 뒤에 다시 해 주세요.",
          });
        }
      }}
      onClose={onClose}
      onCopied={onCopied}
    />
  );
}

function ConnectedCopyDialog({
  trip,
  token,
  onRejected,
  onClose,
  onCopied,
}: {
  trip: Trip;
  token: string;
  onRejected: () => void;
  onClose: () => void;
  onCopied: (created: CreatedTrip) => void;
}) {
  // 만든 사람이라 편집 권한이다. 여행 화면과 같은 기기 저장본을 쓴다.
  const { state, connection } = useTripConnection(
    trip.id,
    token,
    true,
    onRejected,
  );
  // 한 번 맞춘 뒤 끊겨도 폼을 내리지 않는다. 고르던 값이 사라지지 않게 한다.
  const [synced, setSynced] = useState(false);
  if (state.status === "synced" && !synced) {
    setSynced(true);
  }
  // 맞춘 뒤 여행을 다시 받는다. 목록을 띄운 사이 남이 기간을 바꿨을 수 있다.
  const [fresh, setFresh] = useState<
    { status: "ok"; trip: Trip } | { status: "error" } | null
  >(null);
  useEffect(() => {
    if (!synced) {
      return;
    }
    let active = true;
    getTrip(trip.id, token).then(
      (loaded) => active && setFresh({ status: "ok", trip: loaded }),
      () => active && setFresh({ status: "error" }),
    );
    return () => {
      active = false;
    };
  }, [synced, trip.id, token]);
  const source: CopySource =
    fresh?.status === "error"
      ? {
          status: "error",
          message: "여행 정보를 받지 못했어요. 잠시 뒤에 다시 해 주세요.",
        }
      : connection !== null && fresh?.status === "ok"
        ? { status: "ready", doc: connection.doc }
        : !synced &&
            (state.status === "disconnected" || state.status === "unavailable")
          ? {
              status: "error",
              message:
                "서버에 연결하지 못해 여행을 불러오지 못했어요. 연결되면 다시 해 주세요.",
            }
          : { status: "loading" };
  return (
    <CopyTripDialog
      trip={fresh?.status === "ok" ? fresh.trip : trip}
      source={source}
      onClose={onClose}
      onCopy={async (doc, values) => {
        const created = await copyTrip(doc, values, {
          loadSourceTrip: () => getTrip(trip.id, token),
          createTrip,
          storage: localStorage,
        });
        onCopied(created);
      }}
    />
  );
}
