import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { errorMessage } from "../api/errorMessages";
import {
  listMyTrips,
  logout,
  type Me,
  type TripSummary,
} from "../api/endpoints";
import { saveToken } from "../auth/tokenStorage";
import { SiteFooter } from "../components/SiteFooter";
import { Avatar, Loading, Notice, TopBar } from "../components/ui";
import { forgetOwnTripsOnLogout } from "../offline/forgetJoinedTrip";
import { OWNER_COLOR } from "../trip/colors";
import { ListCopyDialog } from "../tripCopy/ListCopyDialog";
import { groupTrips, isArchived } from "../trip/tripList";
import { JoinedTrips } from "./JoinedTrips";
import { NewTripForm } from "./NewTripForm";
import { TripSections } from "./TripCard";
import { useTripArchive } from "./useTripArchive";

type TripsState =
  | { status: "loading" }
  | { status: "ok"; trips: TripSummary[] }
  | { status: "error"; message: string };

/** 로그인한 사람의 첫 화면. 내가 만든 여행 목록과 여행 만들기. */
export function MyTrips({
  me,
  startWithForm = false,
  onLoggedOut,
}: {
  me: Me;
  /** 여행 만들기 칸을 열고 시작한다. 환영 화면의 `새 여행 만들기`로 왔다(결정 0093) */
  startWithForm?: boolean;
  onLoggedOut: () => void;
}) {
  const navigate = useNavigate();
  const [trips, setTrips] = useState<TripsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [formOpen, setFormOpen] = useState(startWithForm);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [copying, setCopying] = useState<TripSummary | null>(null);

  useEffect(() => {
    let active = true;
    listMyTrips().then(
      (list) => active && setTrips({ status: "ok", trips: list }),
      (error: unknown) =>
        active && setTrips({ status: "error", message: errorMessage(error) }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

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
      forgetOwnTripsOnLogout(trips.trips.map((trip) => trip.id));
    }
    onLoggedOut();
  };

  // 보관하고 되돌린 여행은 목록을 다시 받지 않고 그 카드만 바꾼다(결정 0108).
  const archive = useTripArchive(
    useCallback((tripId: string, archivedAt: string | null) => {
      setTrips((current) =>
        current.status === "ok"
          ? {
              ...current,
              trips: current.trips.map((trip) =>
                trip.id === tripId ? { ...trip, archivedAt } : trip,
              ),
            }
          : current,
      );
    }, []),
  );

  // 오늘은 여행마다 그 여행지의 시간대로 센다(결정 0095). 화면을 연 때로 센다.
  const [now] = useState(() => Date.now());
  const mine = useMemo(
    () =>
      new Set(trips.status === "ok" ? trips.trips.map((trip) => trip.id) : []),
    [trips],
  );

  const showForm =
    formOpen || (trips.status === "ok" && trips.trips.length === 0);

  return (
    <div className="page">
      <TopBar
        end={
          <>
            <Link
              to="/account"
              className="account-link"
              aria-label={`${me.nickname}님 계정`}
            >
              <Avatar nickname={me.nickname} color={OWNER_COLOR} />
              <span>{me.nickname}님</span>
            </Link>
            <button
              type="button"
              className="btn"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              로그아웃
            </button>
          </>
        }
      />
      <main className="content">
        {logoutError !== null && <Notice tone="danger">{logoutError}</Notice>}
        <div className="row spread">
          <h1 className="page-title">내 여행</h1>
          {!showForm && (
            <button
              type="button"
              className="btn primary"
              onClick={() => setFormOpen(true)}
            >
              새 여행
            </button>
          )}
        </div>

        {trips.status === "ok" && trips.trips.length === 0 && (
          <p className="sub">
            아직 만든 여행이 없어요. 첫 여행을 만들어 보세요.
          </p>
        )}

        {showForm && (
          <NewTripForm
            autoFocus={formOpen}
            canCancel={trips.status === "ok" && trips.trips.length > 0}
            onCancel={() => setFormOpen(false)}
            onCreated={(created) => {
              saveToken(
                localStorage,
                created.trip.id,
                created.participantToken,
              );
              void navigate(`/trips/${created.trip.id}`);
            }}
          />
        )}

        {trips.status === "loading" && <Loading />}
        {trips.status === "error" && (
          <Notice tone="warn">
            <span>{trips.message}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setTrips({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {archive.notice !== null && (
          <Notice tone={archive.notice.tone}>{archive.notice.text}</Notice>
        )}
        {trips.status === "ok" && trips.trips.length > 0 && (
          <TripSections
            trips={groupTrips(trips.trips, now)}
            now={now}
            label="내가 만든 여행"
            card={(trip) => ({
              pinCount: trip.pinCount,
              participants: trip.participants,
            })}
            action={(trip) => (
              <>
                <button
                  type="button"
                  className="btn link"
                  aria-label={`${trip.title} 복사해서 새 여행`}
                  onClick={() => setCopying(trip)}
                >
                  복사해서 새 여행
                </button>
                <button
                  type="button"
                  className="btn link"
                  aria-label={
                    isArchived(trip)
                      ? `${trip.title} 보관 되돌리기`
                      : `${trip.title} 보관하기`
                  }
                  disabled={archive.busy.has(trip.id)}
                  onClick={() => void archive.toggle(trip)}
                >
                  {isArchived(trip) ? "되돌리기" : "보관하기"}
                </button>
              </>
            )}
          />
        )}
        {copying !== null && (
          <ListCopyDialog
            trip={copying}
            onClose={() => setCopying(null)}
            onCopied={(created) => void navigate(`/trips/${created.trip.id}`)}
          />
        )}
        {trips.status === "ok" && (
          <JoinedTrips title="초대받은 여행" exclude={mine} />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
