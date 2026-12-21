import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router";
import { errorMessage } from "../api/errorMessages";
import { getMe, issueOwnerToken } from "../api/endpoints";
import { accessProblem } from "../auth/linkProblem";
import { decodeParticipantToken } from "../auth/participantToken";
import { resolveTripAccess, type TripAccess } from "../auth/resolveTripAccess";
import { Loading, Notice, TopBar } from "../components/ui";
import { LinkErrorPage } from "./LinkErrorPage";
import { NotFoundPage } from "./NotFoundPage";
import { TripView } from "./TripView";

type AccessState =
  | { status: "loading" }
  | { status: "done"; access: TripAccess }
  /** 새로 받은 토큰까지 서버가 거절했다. 되풀이하지 않고 안내한다. */
  | { status: "rejected" }
  | { status: "error"; message: string };

/** 함께 쓰는 상태를 router state로 넘긴다. 입장 화면이 안내 문구를 고른다. */
export interface JoinRedirectState {
  reason: "expired";
  /** 서버가 토큰을 거절했을 때 그 토큰의 참여자. 입장 화면이 내보낸 사람인지 본다 */
  rejectedId: string | null;
}

/** `/trips/{id}`. 참여자 토큰을 찾은 뒤 여행 화면을 보여 준다. */
export function TripPage() {
  const { tripId = "" } = useParams();
  return <TripAccessGate key={tripId} tripId={tripId} />;
}

function TripAccessGate({ tripId }: { tripId: string }) {
  const [state, setState] = useState<AccessState>({ status: "loading" });
  const [request, setRequest] = useState<{
    attempt: number;
    discardStored: boolean;
    rejectedId: string | null;
  }>({ attempt: 0, discardStored: false, rejectedId: null });
  // 서버가 거절한 토큰. API와 실시간 서버가 같은 토큰을 둘 다 거절해도 한 번으로 센다.
  // 새로 받은 토큰까지 거절하면 되풀이하지 않고 안내한다.
  const rejectedTokens = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    resolveTripAccess(
      tripId,
      {
        storage: localStorage,
        now: () => Date.now(),
        isLoggedIn: async () => (await getMe()) !== null,
        issueOwnerToken,
      },
      { discardStored: request.discardStored },
    ).then(
      (access) => active && setState({ status: "done", access }),
      (error: unknown) =>
        active &&
        setState({ status: "error", message: errorMessage(error, "trip") }),
    );
    return () => {
      active = false;
    };
  }, [tripId, request]);

  const handleTokenRejected = useCallback((token: string) => {
    const rejected = rejectedTokens.current;
    if (rejected.has(token)) {
      return;
    }
    rejected.add(token);
    if (rejected.size > 1) {
      setState({ status: "rejected" });
      return;
    }
    setState({ status: "loading" });
    setRequest((r) => ({
      attempt: r.attempt + 1,
      discardStored: true,
      rejectedId: decodeParticipantToken(token)?.participantId ?? null,
    }));
  }, []);

  if (state.status === "done" && state.access.kind === "token") {
    const { token, claims } = state.access;
    return (
      <TripView
        key={token}
        tripId={tripId}
        token={token}
        claims={claims}
        onTokenRejected={handleTokenRejected}
      />
    );
  }

  // 직접 다시 시도하면 거절 횟수를 처음부터 센다.
  const retry = () => {
    rejectedTokens.current.clear();
    setState({ status: "loading" });
    setRequest((r) => ({ ...r, attempt: r.attempt + 1 }));
  };

  if (state.status === "rejected") {
    return <LinkErrorPage problem="tokenRejected" onRetry={retry} />;
  }
  if (state.status === "done") {
    if (state.access.kind === "notFound") {
      return <NotFoundPage />;
    }
    // 약관에 동의하지 않은 만든 사람. 첫 화면이 동의 화면을 보여 준다(결정 0093).
    if (state.access.kind === "consent") {
      return <Navigate to="/" replace />;
    }
    const problem = accessProblem(state.access);
    if (problem !== null) {
      return <LinkErrorPage problem={problem} />;
    }
  }

  if (state.status === "done" && state.access.kind === "join") {
    const redirect: JoinRedirectState = {
      reason: "expired",
      rejectedId: request.rejectedId,
    };
    return (
      <Navigate
        to={`/join/${encodeURIComponent(state.access.inviteCode)}`}
        replace
        state={redirect}
      />
    );
  }

  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        {state.status === "loading" && (
          <Loading label="여행을 여는 중이에요." />
        )}
        {state.status === "error" && (
          <Notice tone="warn">
            <span>{state.message}</span>
            <button type="button" className="btn" onClick={retry}>
              다시 시도
            </button>
          </Notice>
        )}
      </main>
    </div>
  );
}
