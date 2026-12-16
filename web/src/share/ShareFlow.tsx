import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { errorMessage } from "../api/errorMessages";
import {
  getParticipants,
  getTrip,
  issueOwnerToken,
  listMyTrips,
  previewCandidates,
} from "../api/endpoints";
import { readUsableToken, removeToken } from "../auth/tokenStorage";
import type { CandidateResult } from "../collab/candidates";
import { isWebUrl } from "../collab/pins";
import { KakaoLoginButton, Loading, Notice } from "../components/ui";
import { createApiPlaceSearch } from "../places/placeSearch";
import { formatShortRange } from "../trip/days";
import { todayDate } from "../trip/tripList";
import { rowTitle, type PasteRow } from "../tripMap/pasteReview";
import type { SharedContent } from "./sharedText";
import { ShareFooter } from "./ShareFooter";
import { SharePlace } from "./SharePlace";
import { createShareReview } from "./shareReview";
import {
  initialTripId,
  issueShareToken,
  loadShareTrips,
  type ShareTrip,
  type ShareTrips,
} from "./shareTrips";
import "./share.css";

type TripsState =
  | { kind: "loading" }
  | { kind: "error"; error: unknown }
  | { kind: "ok"; data: ShareTrips };

/** 고른 여행의 토큰. 없으면 목록을 받을 때 있던 토큰을 쓴다 */
type Access =
  | { kind: "issue" }
  | { kind: "ok"; token: string }
  | { kind: "error"; error: unknown }
  | { kind: "rejected" };

/** 공유받은 링크 하나를 여행에 넣는다. 누르기 전에는 문서에 쓰지 않는다 */
export function ShareFlow({ shared }: { shared: SharedContent }) {
  const [trips, setTrips] = useState<TripsState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [accesses, setAccesses] = useState<ReadonlyMap<string, Access>>(
    new Map(),
  );
  const [session] = useState(() =>
    createShareReview(shared, {
      preview: ({ tripId, token }, text) =>
        previewCandidates(tripId, token, text),
      createSearch: createApiPlaceSearch,
    }),
  );
  const { review } = session;
  const state = useSyncExternalStore(review.subscribe, review.getState);
  const row = state.rows[0] ?? null;
  const [result, setResult] = useState<CandidateResult | null>(null);
  const [delivered, setDelivered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const added = result !== null;
  /** 문서에 썼지만 서버가 받은 것을 아직 보지 못했다 */
  const unsent = result?.status === "created" && !delivered;

  useEffect(() => {
    let active = true;
    void loadShareTrips({
      storage: localStorage,
      now: Date.now,
      today: todayDate(),
      listMyTrips,
      getTrip,
      getParticipants,
    }).then((data) => {
      if (!active) {
        return;
      }
      if (data.trips.length === 0 && data.error !== null) {
        setTrips({ kind: "error", error: data.error });
        return;
      }
      setTrips({ kind: "ok", data });
      setPicked((current) => current ?? initialTripId(data.trips));
    });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!unsent) {
      return;
    }
    // 보내는 중에 창을 닫으면 브라우저가 한 번 더 묻는다.
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsent]);

  const options = trips.kind === "ok" ? trips.data.trips : [];
  const option = options.find(({ trip }) => trip.id === picked) ?? null;
  const tripId = option?.trip.id ?? null;
  const region = option?.trip.region ?? "";
  const access = tripId === null ? undefined : accesses.get(tripId);
  const token =
    access === undefined
      ? (option?.token ?? null)
      : access.kind === "ok"
        ? access.token
        : null;
  const issueFor =
    option?.mine === true &&
    token === null &&
    (access === undefined || access.kind === "issue")
      ? tripId
      : null;

  const setAccess = (id: string, next: Access) =>
    setAccesses((current) => new Map(current).set(id, next));

  useEffect(() => {
    if (issueFor === null) {
      return;
    }
    let active = true;
    const finish = (next: Access) => {
      if (active) {
        setAccesses((current) => new Map(current).set(issueFor, next));
      }
    };
    issueShareToken(issueFor, {
      storage: localStorage,
      now: Date.now,
      issueOwnerToken,
    }).then(
      (issued) => finish({ kind: "ok", token: issued }),
      (error: unknown) => finish({ kind: "error", error }),
    );
    return () => {
      active = false;
    };
  }, [issueFor]);

  useEffect(() => {
    if (tripId !== null && token !== null) {
      session.use({ tripId, token, region });
    }
  }, [session, tripId, token, region]);

  /** 실시간 서버가 토큰을 거절했다. 만든 사람이면 한 번만 다시 받는다 */
  const handleRejected = (rejected: ShareTrip, rejectedToken: string) => {
    const { id } = rejected.trip;
    const stored = readUsableToken(localStorage, id, Date.now());
    if (stored?.token === rejectedToken) {
      removeToken(localStorage, id);
    }
    setAccess(
      id,
      rejected.mine && access === undefined
        ? { kind: "issue" }
        : { kind: "rejected" },
    );
  };

  return (
    <div className="share-screen">
      <header className="share-head">
        <Link
          to="/"
          className="share-close"
          aria-label="닫기"
          onClick={(event) => {
            if (unsent) {
              event.preventDefault();
              setLeaving(true);
            }
          }}
        >
          <CloseIcon />
        </Link>
        <div>
          <h1>후보로 넣기</h1>
          <p className="faint">
            {shared.link !== null
              ? "공유받은 링크예요"
              : "공유받은 장소 이름이에요"}
          </p>
        </div>
      </header>

      <main className="share-body">
        {leaving && unsent && (
          <Notice tone="warn">
            <span>아직 보내지 못했어요. 닫으면 후보가 사라질 수 있어요.</span>
            <button
              type="button"
              className="btn small"
              onClick={() => setLeaving(false)}
            >
              기다리기
            </button>
            <Link to="/" className="btn small">
              그래도 닫기
            </Link>
          </Notice>
        )}
        <SharedCard
          shared={shared}
          row={row}
          loading={state.phase === "loading"}
        />

        {trips.kind === "loading" && (
          <Loading label="여행을 불러오는 중이에요." />
        )}
        {trips.kind === "error" && (
          <Notice tone="warn">
            <span>{errorMessage(trips.error)}</span>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setTrips({ kind: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {trips.kind === "ok" &&
          (options.length === 0 ? (
            <NoTrips data={trips.data} />
          ) : (
            <TripPicker
              data={trips.data}
              picked={picked}
              disabled={added}
              onPick={setPicked}
            />
          ))}

        {access?.kind === "error" && tripId !== null && (
          <Notice tone="warn">
            <span>{errorMessage(access.error)}</span>
            <button
              type="button"
              className="btn small"
              onClick={() => setAccess(tripId, { kind: "issue" })}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {access?.kind === "rejected" && tripId !== null && (
          <Notice tone="warn">
            <span>
              이 여행에는 다시 들어가야 해요.
              {unsent &&
                " 방금 넣은 후보는 보내지 못했어요. 들어간 뒤 후보에 없으면 다시 공유해 주세요."}
            </span>
            <Link to={`/trips/${tripId}`}>여행 열기</Link>
          </Notice>
        )}

        {state.error !== null && token !== null && (
          <Notice tone="warn">
            <span>{errorMessage(state.error, "trip")}</span>
            <button type="button" className="btn small" onClick={session.retry}>
              다시 시도
            </button>
          </Notice>
        )}
        {state.phase === "review" && row === null && (
          <Notice tone="warn">읽을 수 있는 링크나 장소 이름이 없어요.</Notice>
        )}
        {row !== null && !added && (
          <SharePlace key={row.key} row={row} review={review} />
        )}
      </main>

      {option !== null && token !== null ? (
        <ShareFooter
          key={`${option.trip.id}:${token}`}
          option={option}
          token={token}
          row={row}
          result={result}
          delivered={delivered}
          onAdded={setResult}
          onDelivered={() => setDelivered(true)}
          onRejected={() => handleRejected(option, token)}
        />
      ) : (
        <footer className="share-foot">
          <button type="button" className="btn primary large" disabled>
            후보로 넣기
          </button>
          <p className="faint center">
            {issueFor !== null
              ? "여행에 들어가는 중이에요."
              : options.length > 0 && option === null
                ? "어느 여행에 넣을지 골라 주세요."
                : "넣을 여행이 있어야 해요."}
          </p>
        </footer>
      )}
    </div>
  );
}

/** 받은 링크의 사진과 제목. 주소는 누를 수 없게 글로만 그린다 */
function SharedCard({
  shared,
  row,
  loading,
}: {
  shared: SharedContent;
  row: PasteRow | null;
  loading: boolean;
}) {
  const image = isWebUrl(row?.candidate.imageUrl)
    ? row.candidate.imageUrl
    : null;
  const read = row?.candidate.status === "OK";
  return (
    <section className="share-card" aria-label="공유받은 내용">
      {image !== null && (
        <img src={image} alt="" referrerPolicy="no-referrer" />
      )}
      <div className="share-card-text">
        {loading ? (
          <span className="faint" role="status">
            링크를 읽는 중이에요.
          </span>
        ) : (
          read && <span className="faint">링크에서 읽었어요</span>
        )}
        <strong>
          {row !== null ? rowTitle(row) : (shared.name ?? "공유받은 링크")}
        </strong>
        {shared.link !== null && (
          <span className="faint share-link">{shared.link}</span>
        )}
      </div>
    </section>
  );
}

function TripPicker({
  data,
  picked,
  disabled,
  onPick,
}: {
  data: ShareTrips;
  picked: string | null;
  disabled: boolean;
  onPick: (tripId: string) => void;
}) {
  return (
    <fieldset className="plain" disabled={disabled}>
      <legend className="share-label">어느 여행에 넣을까요</legend>
      <div className="share-trips">
        {data.trips.map(({ trip, participants }) => (
          <label key={trip.id} className="pick">
            <input
              type="radio"
              name="share-trip"
              checked={picked === trip.id}
              onChange={() => onPick(trip.id)}
            />
            <span className="share-trip-title">{trip.title}</span>
            <span className="faint">
              {formatShortRange(trip.startDate, trip.endDate)} ·{" "}
              {participants.length}명
            </span>
          </label>
        ))}
        {data.error !== null && (
          <p className="faint">불러오지 못한 여행이 있어요.</p>
        )}
        {!data.loggedIn && !disabled && (
          <p className="faint">
            내가 만든 여행이 안 보이면 첫 화면에서 로그인한 뒤 다시 공유해
            주세요.
          </p>
        )}
      </div>
    </fieldset>
  );
}

function NoTrips({ data }: { data: ShareTrips }) {
  return (
    <section className="card" aria-labelledby="share-no-trips">
      <h2 id="share-no-trips" className="section-title">
        넣을 수 있는 여행이 없어요
      </h2>
      <p className="sub">
        {data.viewOnly > 0
          ? "보기 권한으로 들어간 여행에는 후보를 넣을 수 없어요. 초대한 사람에게 편집 링크를 받아 주세요."
          : data.loggedIn
            ? "여행을 만든 뒤 다시 공유해 주세요."
            : "초대 링크로 여행에 들어가거나 로그인한 뒤 다시 공유해 주세요."}
      </p>
      {data.loggedIn ? (
        <Link to="/" className="btn">
          내 여행으로 가기
        </Link>
      ) : (
        <KakaoLoginButton />
      )}
    </section>
  );
}

function CloseIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
