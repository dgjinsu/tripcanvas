import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { isApiError, NETWORK_ERROR_STATUS } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { getMe, type Me } from "../api/endpoints";
import { listUsableTokens } from "../auth/tokenStorage";
import { LoginConsentNote, SiteFooter } from "../components/SiteFooter";
import { clearDemoImport, hasDemoImport } from "../demo/demoImportStore";
import { KakaoLoginButton, Loading, Notice, TopBar } from "../components/ui";
import { listOpenableSavedTrips } from "../offline/savedTrips";
import { JoinedTrips } from "./JoinedTrips";
import { LandingSteps } from "./LandingSteps";
import type { WithdrawnState } from "./AccountPage";
import { ConsentStep } from "./ConsentStep";
import { DemoImportStep } from "./LazyDemoImportStep";
import { MyTrips } from "./MyTrips";
import { SavedTrips } from "./SavedTrips";
import { WelcomeStep } from "./WelcomeStep";

/**
 * 로그인한 사람에게 보여 줄 것(결정 0093).
 * `consent`는 약관 동의, `welcome`은 처음 동의한 바로 뒤의 환영, `trips`는 내 여행 목록이다.
 * `newTrip`은 환영 화면의 `새 여행 만들기`로 온 내 여행 목록이다. 여행 만들기 칸이 열려 있다.
 * `demoImport`는 견본을 담아 두고 로그인한 사람의 가져오기다(결정 0102). 동의한 뒤에 보여 주고 환영 화면 대신이다.
 */
type LoggedInStep = "consent" | "welcome" | "trips" | "newTrip" | "demoImport";

/** 견본을 담아 두고 로그인했는가. 하루가 지났거나 깨진 것은 여기서 지워진다 */
const demoWaiting = () => hasDemoImport(localStorage, Date.now());

/** 동의하지 않고 로그아웃했다. 처음 온 사람인지에 따라 첫 화면의 안내가 다르다 */
type Declined = "first" | "update" | null;

type MeState =
  | { status: "loading" }
  | { status: "loggedOut" }
  | { status: "loggedIn"; me: Me; step: LoggedInStep }
  /** `offline`이면 서버에 닿지 못했다. 이 기기에 저장된 여행을 보여 준다(결정 0077) */
  | { status: "error"; message: string; offline: boolean };

/** `/`. 로그인 전이면 첫 화면, 로그인 뒤면 내 여행 목록이다. */
export function HomePage() {
  const [state, setState] = useState<MeState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [declined, setDeclined] = useState<Declined>(null);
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
            me === null
              ? { status: "loggedOut" }
              : {
                  status: "loggedIn",
                  me,
                  step:
                    me.consentRequired === true
                      ? "consent"
                      : demoWaiting()
                        ? "demoImport"
                        : "trips",
                },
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
    const { me, step } = state;
    const toTrips = () => setState({ status: "loggedIn", me, step: "trips" });
    if (step === "consent") {
      return (
        <ConsentStep
          me={me}
          onAgreed={(agreed) =>
            setState({
              status: "loggedIn",
              me: agreed,
              // 환영 화면은 처음 동의한 바로 뒤에만 보여 준다. 바뀐 판에 다시 동의하면 보여 주지 않는다.
              // 견본을 담아 두고 왔으면 그것부터 만든다.
              step: demoWaiting()
                ? "demoImport"
                : (me.consent ?? null) === null
                  ? "welcome"
                  : "trips",
            })
          }
          onDeclined={() => {
            // 가입하지 않으면 만들 여행도 없다. 담아 둔 견본을 남기지 않는다.
            clearDemoImport(localStorage);
            setDeclined((me.consent ?? null) === null ? "first" : "update");
            setState({ status: "loggedOut" });
          }}
        />
      );
    }
    if (step === "demoImport") {
      return <DemoImportStep me={me} onSkip={toTrips} />;
    }
    if (step === "welcome") {
      return (
        <WelcomeStep
          me={me}
          onNewTrip={() =>
            setState({ status: "loggedIn", me, step: "newTrip" })
          }
        />
      );
    }
    return (
      <MyTrips
        me={me}
        startWithForm={step === "newTrip"}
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
            declined={declined}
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
  declined,
  serverError,
  offline,
  onRetry,
}: {
  withdrawn: boolean;
  declined: Declined;
  serverError: string | null;
  offline: boolean;
  onRetry: () => void;
}) {
  const [params] = useSearchParams();
  const loginFailed = params.get("login") === "failed";
  // 견본을 담아 두고 로그인하지 못했다(결정 0102). 다시 로그인하면 이어 간다.
  const [demoKept] = useState(demoWaiting);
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
      {declined === "first" && (
        <Notice>약관에 동의하지 않아 가입하지 않았어요. 로그아웃했어요.</Notice>
      )}
      {declined === "update" && (
        <Notice>
          바뀐 약관에 동의하지 않아 로그아웃했어요. 만든 여행은 그대로 있어요.
        </Notice>
      )}
      {demoKept && (
        <Notice>
          견본에서 해 본 것을 담아 뒀어요. 카카오로 시작하면 내 여행으로
          만들어요.
        </Notice>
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
          <LoginConsentNote />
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
            <LoginConsentNote />
          </section>
          <LandingSteps />
        </>
      )}
    </>
  );
}
