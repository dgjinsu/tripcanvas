import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router";
import { errorMessage } from "../api/errorMessages";
import { getMe, issueOwnerToken } from "../api/endpoints";
import { resolveTripAccess, type TripAccess } from "../auth/resolveTripAccess";
import { KakaoLoginButton, Loading, Notice, TopBar } from "../components/ui";
import { TripView } from "./TripView";

type AccessState =
  | { status: "loading" }
  | { status: "done"; access: TripAccess }
  | { status: "error"; message: string };

/** 함께 쓰는 상태를 router state로 넘긴다. 입장 화면이 안내 문구를 고른다. */
export interface JoinRedirectState {
  reason: "expired";
}

/** `/trips/{id}`. 참여자 토큰을 찾은 뒤 여행 화면을 보여 준다. */
export function TripPage() {
  const { tripId = "" } = useParams();
  return <TripAccessGate key={tripId} tripId={tripId} />;
}

function TripAccessGate({ tripId }: { tripId: string }) {
  const [state, setState] = useState<AccessState>({ status: "loading" });
  const [request, setRequest] = useState({ attempt: 0, discardStored: false });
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
      setState({
        status: "error",
        message: "이 기기의 입장 정보가 맞지 않아요. 다시 들어와 주세요.",
      });
      return;
    }
    setState({ status: "loading" });
    setRequest((r) => ({ attempt: r.attempt + 1, discardStored: true }));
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

  if (state.status === "done" && state.access.kind === "join") {
    const redirect: JoinRedirectState = { reason: "expired" };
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
            <button
              type="button"
              className="btn"
              onClick={() => {
                // 직접 다시 시도하면 거절 횟수를 처음부터 센다.
                rejectedTokens.current.clear();
                setState({ status: "loading" });
                setRequest((r) => ({ ...r, attempt: r.attempt + 1 }));
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {state.status === "done" && state.access.kind === "login" && (
          <section className="card">
            <h1 className="section-title">
              이 여행에 들어가려면 확인이 필요해요
            </h1>
            <p className="sub">여행을 만든 사람이라면 로그인해 주세요.</p>
            <p className="sub">
              초대받았다면 받은 초대 링크로 다시 들어와 주세요.
            </p>
            <div>
              <KakaoLoginButton />
            </div>
          </section>
        )}
        {state.status === "done" && state.access.kind === "forbidden" && (
          <section className="card">
            <h1 className="section-title">내가 만든 여행이 아니에요</h1>
            <p className="sub">초대받았다면 받은 초대 링크로 들어와 주세요.</p>
          </section>
        )}
        {state.status === "done" && state.access.kind === "notFound" && (
          <section className="card">
            <h1 className="section-title">없는 여행이에요</h1>
            <p className="sub">주소를 다시 확인해 주세요.</p>
          </section>
        )}
      </main>
    </div>
  );
}
