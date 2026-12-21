import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { isApiError, NETWORK_ERROR_STATUS } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { getMe, type Me } from "../api/endpoints";
import { listUsableTokens } from "../auth/tokenStorage";
import { ConsentNote, SiteFooter } from "../components/SiteFooter";
import { KakaoLoginButton, Loading, Notice, TopBar } from "../components/ui";
import { listOpenableSavedTrips } from "../offline/savedTrips";
import { JoinedTrips } from "./JoinedTrips";
import { LandingSteps } from "./LandingSteps";
import type { WithdrawnState } from "./AccountPage";
import { MyTrips } from "./MyTrips";
import { SavedTrips } from "./SavedTrips";

type MeState =
  | { status: "loading" }
  | { status: "loggedOut" }
  | { status: "loggedIn"; me: Me }
  /** `offline`이면 서버에 닿지 못했다. 이 기기에 저장된 여행을 보여 준다(결정 0077) */
  | { status: "error"; message: string; offline: boolean };

/** `/`. 로그인 전이면 첫 화면, 로그인 뒤면 내 여행 목록이다. */
export function HomePage() {
  const [state, setState] = useState<MeState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();
  // 탈퇴하고 오면 한 번 알린다(결정 0089). 새로 고쳐도 다시 뜨지 않게 주소의 상태는 바로 비운다.
  const [withdrawn] = useState(
    () =>
      (location.state as Partial<WithdrawnState> | null)?.withdrawn === true,
  );
  useEffect(() => {
    if (withdrawn) {
      void navigate(".", { replace: true, state: null });
    }
  }, [withdrawn, navigate]);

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
          setState({
            status: "error",
            message: errorMessage(error),
            offline: isApiError(error, NETWORK_ERROR_STATUS),
          });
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
      <main className="content">
        {state.status === "loading" ? (
          <Loading />
        ) : (
          <Landing
            withdrawn={withdrawn}
            serverError={state.status === "error" ? state.message : null}
            offline={state.status === "error" && state.offline}
            onRetry={() => {
              setState({ status: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function Landing({
  withdrawn,
  serverError,
  offline,
  onRetry,
}: {
  withdrawn: boolean;
  serverError: string | null;
  offline: boolean;
  onRetry: () => void;
}) {
  const [params] = useSearchParams();
  const loginFailed = params.get("login") === "failed";
  // 들어간 여행이 있는 사람에게는 소개보다 여행이 먼저다. 받기 전에는 이 기기의 토큰으로 짐작한다.
  const [joined, setJoined] = useState<"loading" | "some" | "none">(() =>
    listUsableTokens(localStorage, Date.now()).length > 0 ? "loading" : "none",
  );
  const handleLoaded = useCallback(
    (count: number) => setJoined(count > 0 ? "some" : "none"),
    [],
  );
  // 인터넷이 없으면 서버에 묻지 않고 이 기기에 저장된 여행을 보여 준다.
  const saved = useMemo(
    () => (offline ? listOpenableSavedTrips(localStorage) : []),
    [offline],
  );
  if (saved.length > 0) {
    return (
      <>
        <Notice tone="warn">
          <span>{serverError}</span>
          <button type="button" className="btn" onClick={onRetry}>
            다시 시도
          </button>
        </Notice>
        <SavedTrips saved={saved} />
      </>
    );
  }

  return (
    <>
      {withdrawn && (
        <Notice tone="ok">탈퇴했어요. 내가 만든 여행을 모두 지웠어요.</Notice>
      )}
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
      {joined === "loading" && <Loading label="여행을 불러오는 중이에요." />}
      <JoinedTrips
        title="이 기기에서 들어간 여행"
        onLoaded={handleLoaded}
        main
      />
      {joined === "some" && (
        <section className="card landing-login" aria-labelledby="landing-login">
          <div>
            <h2 id="landing-login" className="section-title">
              내 여행도 만들어 보세요
            </h2>
            <p className="faint">여행을 만드는 사람만 로그인해요.</p>
          </div>
          <KakaoLoginButton />
          <ConsentNote action="카카오로 시작하면" />
        </section>
      )}
      {joined === "none" && (
        <>
          <section className="landing-hero">
            <h1 className="page-title">여럿이 한 지도에서 여행을 같이 짜요</h1>
            <p className="lead">
              장소를 모으고, 투표로 정하고, 날짜별 동선까지 함께 만들어요.
            </p>
            <div className="landing-actions">
              <KakaoLoginButton />
              <Link className="btn" to="/demo">
                견본 여행 둘러보기
              </Link>
            </div>
            <p className="faint">
              <span className="nobreak">여행을 만드는 사람만 로그인해요.</span>{" "}
              <span className="nobreak">
                초대 링크를 받았다면 로그인 없이 들어와요.
              </span>
            </p>
            <ConsentNote action="카카오로 시작하면" />
          </section>
          <LandingSteps />
        </>
      )}
    </>
  );
}
