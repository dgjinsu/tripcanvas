import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { errorMessage } from "../api/errorMessages";
import {
  getMe,
  listMyTrips,
  logout,
  type Me,
  type TripSummary,
} from "../api/endpoints";
import { Avatar, Loading, Notice, TopBar } from "../components/ui";
import { consentText } from "../legal/consent";
import {
  forgetJoinedTrip,
  forgetOwnTripsOnLogout,
} from "../offline/forgetJoinedTrip";
import { OWNER_COLOR } from "../trip/colors";
import { WithdrawDialog } from "./WithdrawDialog";
import "./account.css";

type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; value: T }
  | { status: "error"; message: string };

/** 첫 화면이 탈퇴 안내를 띄우는 주소 상태(결정 0089) */
export interface WithdrawnState {
  withdrawn: true;
}

/**
 * `/account`. 로그인한 사람의 계정(결정 0089, 시안 W70-Account, M16-Account).
 * 우리가 가진 값만 보여 준다. 고치는 칸은 없다. 로그인하지 않았으면 첫 화면으로 간다.
 */
export function AccountPage() {
  const navigate = useNavigate();
  const [me, setMe] = useState<Loaded<Me | null>>({ status: "loading" });
  const [meAttempt, setMeAttempt] = useState(0);
  const [trips, setTrips] = useState<Loaded<TripSummary[]>>({
    status: "loading",
  });
  const [tripsAttempt, setTripsAttempt] = useState(0);
  const [asking, setAsking] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getMe().then(
      (value) => active && setMe({ status: "ok", value }),
      (error: unknown) =>
        active && setMe({ status: "error", message: errorMessage(error) }),
    );
    return () => {
      active = false;
    };
  }, [meAttempt]);

  const loggedIn = me.status === "ok" && me.value !== null;
  useEffect(() => {
    if (!loggedIn) {
      return;
    }
    let active = true;
    listMyTrips().then(
      (list) => active && setTrips({ status: "ok", value: list }),
      (error: unknown) =>
        active && setTrips({ status: "error", message: errorMessage(error) }),
    );
    return () => {
      active = false;
    };
  }, [loggedIn, tripsAttempt]);

  if (me.status === "ok" && me.value === null) {
    return <Navigate to="/" replace />;
  }

  const handleLogout = async () => {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
    } catch (error) {
      setLogoutError(errorMessage(error));
      setLoggingOut(false);
      return;
    }
    if (trips.status === "ok") {
      forgetOwnTripsOnLogout(trips.value.map((trip) => trip.id));
    }
    void navigate("/", { replace: true });
  };

  const handleWithdrawn = (owned: readonly TripSummary[]) => {
    // 초대받은 여행의 토큰은 남긴다. 그 여행은 그대로라 계속 들어간다.
    for (const trip of owned) {
      forgetJoinedTrip(trip.id);
    }
    const state: WithdrawnState = { withdrawn: true };
    void navigate("/", { replace: true, state });
  };

  return (
    <div className="page">
      <TopBar />
      <main className="content account">
        <Link to="/" className="back-link">
          ← 내 여행
        </Link>
        <h1 className="page-title">계정</h1>
        {me.status === "loading" && <Loading />}
        {me.status === "error" && (
          <Notice tone="warn">
            <span>{me.message}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setMe({ status: "loading" });
                setMeAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {me.status === "ok" && me.value !== null && (
          <>
            {logoutError !== null && (
              <Notice tone="danger">{logoutError}</Notice>
            )}
            <section
              className="card account-profile"
              aria-labelledby="account-name"
            >
              <div className="account-person">
                <Avatar nickname={me.value.nickname} color={OWNER_COLOR} />
                <div className="account-person-text">
                  <h2 id="account-name" className="section-title">
                    {me.value.nickname}
                  </h2>
                  <p className="faint">카카오에서 받은 이름이에요.</p>
                </div>
              </div>
              <button
                type="button"
                className="btn"
                disabled={loggingOut}
                onClick={() => void handleLogout()}
              >
                로그아웃
              </button>
            </section>

            <section className="card" aria-labelledby="account-data">
              <h2 id="account-data" className="section-title">
                트립캔버스가 가진 정보
              </h2>
              <dl className="account-facts">
                <div>
                  <dt>이름</dt>
                  <dd>{me.value.nickname}</dd>
                </div>
                <div>
                  <dt>로그인</dt>
                  <dd>
                    카카오 <span className="chip ok">연결됨</span>
                  </dd>
                </div>
                <div>
                  <dt>약관 동의</dt>
                  <dd>{consentText(me.value.consent ?? null)}</dd>
                </div>
                <div>
                  <dt>내가 만든 여행</dt>
                  <dd>
                    {trips.status === "ok"
                      ? `${trips.value.length}개`
                      : trips.status === "loading"
                        ? "세는 중이에요"
                        : "불러오지 못했어요"}
                  </dd>
                </div>
              </dl>
              <p className="faint">
                카카오에서는 이름만 받아요. 프로필 사진, 이메일, 전화번호는 받지
                않아요.
              </p>
            </section>

            <section className="card" aria-labelledby="account-help">
              <h2 id="account-help" className="section-title">
                도움
              </h2>
              <ul className="account-links">
                <li>
                  <Link to="/help">도움말</Link>
                </li>
                <li>
                  <Link to="/terms">이용약관</Link>
                </li>
                <li>
                  <Link to="/privacy">개인정보 처리방침</Link>
                </li>
              </ul>
            </section>

            <section
              className="card account-danger"
              aria-labelledby="account-withdraw"
            >
              <h2 id="account-withdraw" className="section-title">
                회원 탈퇴
              </h2>
              <div className="row spread head-row">
                <span>
                  내가 만든 여행이 모두 지워지고 카카오 연결이 끊겨요. 되돌릴 수
                  없어요.
                </span>
                <button
                  type="button"
                  className="btn danger"
                  disabled={trips.status !== "ok" || loggingOut}
                  onClick={() => setAsking(true)}
                >
                  회원 탈퇴
                </button>
              </div>
              {trips.status === "error" && (
                <Notice tone="warn">
                  <span>지워질 여행을 불러오지 못했어요. {trips.message}</span>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      setTrips({ status: "loading" });
                      setTripsAttempt((n) => n + 1);
                    }}
                  >
                    다시 시도
                  </button>
                </Notice>
              )}
            </section>
            {asking && trips.status === "ok" && (
              <WithdrawDialog
                trips={trips.value}
                onClose={() => setAsking(false)}
                onWithdrawn={() => handleWithdrawn(trips.value)}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
