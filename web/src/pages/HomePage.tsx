import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { errorMessage } from "../api/errorMessages";
import { getMe, type Me } from "../api/endpoints";
import { KakaoLoginButton, Loading, Notice, TopBar } from "../components/ui";
import { JoinedTrips } from "./JoinedTrips";
import { MyTrips } from "./MyTrips";

type MeState =
  | { status: "loading" }
  | { status: "loggedOut" }
  | { status: "loggedIn"; me: Me }
  | { status: "error"; message: string };

/** `/`. 로그인 전이면 첫 화면, 로그인 뒤면 내 여행 목록이다. */
export function HomePage() {
  const [state, setState] = useState<MeState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    getMe().then(
      (me) => {
        if (active) {
          setState(
            me === null ? { status: "loggedOut" } : { status: "loggedIn", me },
          );
        }
      },
      (error: unknown) => {
        if (active) {
          setState({ status: "error", message: errorMessage(error) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  if (state.status === "loggedIn") {
    return (
      <MyTrips
        me={state.me}
        onLoggedOut={() => setState({ status: "loggedOut" })}
      />
    );
  }

  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        {state.status === "loading" ? (
          <Loading />
        ) : (
          <Landing
            serverError={state.status === "error" ? state.message : null}
            onRetry={() => {
              setState({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </main>
    </div>
  );
}

function Landing({
  serverError,
  onRetry,
}: {
  serverError: string | null;
  onRetry: () => void;
}) {
  const [params] = useSearchParams();
  const loginFailed = params.get("login") === "failed";

  return (
    <>
      {loginFailed && (
        <Notice tone="danger">
          카카오 로그인에 실패했어요. 다시 시도해 주세요.
        </Notice>
      )}
      {serverError !== null && (
        <Notice tone="warn">
          <span>{serverError}</span>
          <button type="button" className="btn" onClick={onRetry}>
            다시 시도
          </button>
        </Notice>
      )}
      <section className="landing-hero">
        <h1 className="page-title">여럿이 한 지도에서 여행을 같이 짜요</h1>
        <p className="lead">
          장소를 모으고, 투표로 정하고, 날짜별 동선까지 함께 만들어요.
        </p>
        <KakaoLoginButton />
        <p className="faint">
          여행을 만드는 사람만 로그인해요. 초대 링크를 받았다면 로그인 없이
          들어와요.
        </p>
      </section>
      <JoinedTrips title="이 기기에서 들어간 여행" />
    </>
  );
}
