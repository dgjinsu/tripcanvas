import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { isApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { agreeToTerms, listMyTrips, logout, type Me } from "../api/endpoints";
import { SiteFooter } from "../components/SiteFooter";
import { Avatar, Notice, TopBar } from "../components/ui";
import { changedSince, CURRENT_VERSIONS } from "../legal/consent";
import { forgetOwnTripsOnLogout } from "../offline/forgetJoinedTrip";
import { OWNER_COLOR } from "../trip/colors";
import "./signup.css";

/**
 * 카카오로 로그인한 뒤 약관 동의(결정 0093, 시안 W06-Login). 첫 화면(`/`)이 내 여행 목록 대신 보여 준다.
 * 처음 온 사람과 판이 바뀐 사람이 같은 화면을 쓴다. 바뀐 문서에는 `바뀜`을 붙인다.
 * 동의하지 않으면 로그아웃한다.
 */
export function ConsentStep({
  me,
  onAgreed,
  onDeclined,
}: {
  me: Me;
  /** 서버가 적은 뒤의 내 정보 */
  onAgreed: (me: Me) => void;
  /** 로그아웃까지 끝났다 */
  onDeclined: () => void;
}) {
  const previous = me.consent ?? null;
  const first = previous === null;
  const changed = changedSince(previous);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{
    message: string;
    reload: boolean;
  } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const all = terms && privacy;

  // 로그인하고 돌아오면 이 화면이 처음이다. 화면 읽기 프로그램이 제목부터 읽게 한다.
  useEffect(() => {
    title.current?.focus();
  }, []);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      onAgreed(await agreeToTerms(CURRENT_VERSIONS));
    } catch (failure) {
      setError({
        message: errorMessage(failure, "consent"),
        reload: isApiError(failure, 409),
      });
      setBusy(false);
    }
  };

  const decline = async () => {
    setBusy(true);
    setError(null);
    // 바뀐 판을 거절한 사람은 만든 여행이 있다. 여느 로그아웃처럼 이 기기의 토큰과 저장본을 지운다.
    // 동의 전에도 목록은 받는다. 못 받으면 로그아웃만 한다.
    const ownTrips = first
      ? []
      : await listMyTrips().then(
          (trips) => trips.map((trip) => trip.id),
          () => [],
        );
    try {
      await logout();
    } catch (failure) {
      setError({ message: errorMessage(failure), reload: false });
      setBusy(false);
      return;
    }
    forgetOwnTripsOnLogout(ownTrips);
    onDeclined();
  };

  return (
    <div className="page">
      <TopBar />
      <main className="content signup">
        <section className="card signup-card" aria-labelledby="signup-title">
          <div className="signup-head">
            <h1
              id="signup-title"
              className="signup-title"
              ref={title}
              tabIndex={-1}
            >
              {first ? "반가워요, 처음 오셨네요" : "약관이 바뀌었어요"}
            </h1>
            <p className="sub">
              {first
                ? "트립캔버스를 쓰기 전에 아래 두 문서를 확인해 주세요."
                : "계속 쓰려면 바뀐 내용을 확인하고 다시 동의해 주세요."}
            </p>
          </div>

          <div className="signup-profile">
            <Avatar nickname={me.nickname} color={OWNER_COLOR} />
            <div className="signup-profile-text">
              <span className="faint">카카오 닉네임</span>
              <strong>{me.nickname}</strong>
            </div>
          </div>

          <fieldset className="plain signup-terms">
            <legend className="section-title">약관 동의</legend>
            <label className="signup-check all">
              <input
                type="checkbox"
                checked={all}
                disabled={busy}
                onChange={(event) => {
                  setTerms(event.target.checked);
                  setPrivacy(event.target.checked);
                }}
              />
              모두 동의해요
            </label>
            <div className="signup-check-row">
              <label className="signup-check">
                <input
                  type="checkbox"
                  checked={terms}
                  disabled={busy}
                  onChange={(event) => setTerms(event.target.checked)}
                />
                <span className="chip ok">필수</span>
                <span>이용약관에 동의해요</span>
                {changed.terms && <span className="chip warn">바뀜</span>}
              </label>
              <a
                href="/terms"
                target="_blank"
                rel="noreferrer"
                aria-label="이용약관 보기, 새 탭에서 열려요"
              >
                보기
              </a>
            </div>
            <div className="signup-check-row">
              <label className="signup-check">
                <input
                  type="checkbox"
                  checked={privacy}
                  disabled={busy}
                  onChange={(event) => setPrivacy(event.target.checked)}
                />
                <span className="chip ok">필수</span>
                <span>개인정보 수집과 이용에 동의해요</span>
                {changed.privacy && <span className="chip warn">바뀜</span>}
              </label>
              <a
                href="/privacy"
                target="_blank"
                rel="noreferrer"
                aria-label="개인정보 처리방침 보기, 새 탭에서 열려요"
              >
                보기
              </a>
            </div>
          </fieldset>

          {error !== null && (
            <Notice tone="danger">
              <span>{error.message}</span>
              {error.reload && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => window.location.reload()}
                >
                  새로 고치기
                </button>
              )}
            </Notice>
          )}

          <div className="signup-actions">
            <button
              type="button"
              className="btn primary large"
              disabled={!all || busy}
              onClick={() => void agree()}
            >
              {first ? "동의하고 시작하기" : "동의하고 계속하기"}
            </button>
            <button
              type="button"
              className="btn link"
              disabled={busy}
              onClick={() => void decline()}
            >
              동의하지 않아요
            </button>
          </div>
          <p className="faint signup-foot">
            {first ? (
              "동의하지 않으면 로그아웃해요. 가입하지 않은 채로 남아요."
            ) : (
              <>
                동의하지 않으면 로그아웃해요. 만든 여행은 그대로 있어요. 탈퇴는{" "}
                <Link to="/account">계정 설정</Link>에서 해요.
              </>
            )}
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
