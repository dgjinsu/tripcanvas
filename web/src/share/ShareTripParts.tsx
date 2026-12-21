import { Link } from "react-router";
import { errorMessage } from "../api/errorMessages";
import { KakaoLoginButton, Loading, Notice } from "../components/ui";
import { formatShortRange } from "../trip/days";
import type { ShareTrips } from "./shareTrips";
import type { ShareTripChoice } from "./useShareTrip";

// 링크 공유와 사진 공유가 같이 쓰는 여행 고르기 조각(결정 0039).

/**
 * 여행 목록을 받는 중, 받지 못함, 여행 고르기, 토큰 받기 실패와 거절을 그린다.
 * `locked`면 넣은 뒤라 다른 여행을 고르지 못한다. `rejectedNote`는 거절됐을 때 덧붙일 글이다
 */
export function ShareTripSection({
  choice,
  locked,
  rejectedNote,
}: {
  choice: ShareTripChoice;
  locked: boolean;
  rejectedNote?: string;
}) {
  const { trips, options, option, access } = choice;
  const tripId = option?.trip.id ?? null;
  return (
    <>
      {trips.kind === "loading" && (
        <Loading label="여행을 불러오는 중이에요." />
      )}
      {trips.kind === "error" && (
        <Notice tone="warn">
          <span>{errorMessage(trips.error)}</span>
          <button
            type="button"
            className="btn small"
            onClick={choice.retryTrips}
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
            picked={choice.picked}
            disabled={locked}
            onPick={choice.pick}
          />
        ))}

      {access?.kind === "error" && tripId !== null && (
        <Notice tone="warn">
          <span>{errorMessage(access.error)}</span>
          <button
            type="button"
            className="btn small"
            onClick={choice.retryIssue}
          >
            다시 시도
          </button>
        </Notice>
      )}
      {access?.kind === "rejected" && tripId !== null && (
        <Notice tone="warn">
          <span>
            이 여행에는 다시 들어가야 해요.
            {rejectedNote !== undefined && ` ${rejectedNote}`}
          </span>
          <Link to={`/trips/${tripId}`}>여행 열기</Link>
        </Notice>
      )}
    </>
  );
}

/** 여행을 고르지 못해 아직 누를 수 없는 아래 단추 */
export function ShareFootWaiting({
  choice,
  label,
  note,
}: {
  choice: ShareTripChoice;
  label: string;
  /** 여행 말고 기다리는 것이 있을 때의 글 */
  note?: string;
}) {
  return (
    <footer className="share-foot">
      <button type="button" className="btn primary large" disabled>
        {label}
      </button>
      <p className="faint center">
        {note !== undefined
          ? note
          : choice.issueFor !== null
            ? "여행에 들어가는 중이에요."
            : choice.options.length > 0 && choice.option === null
              ? "어느 여행에 넣을지 골라 주세요."
              : "넣을 여행이 있어야 해요."}
      </p>
    </footer>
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

/** 머리의 닫기. 보내는 중이면 `onBlocked`를 부르고 떠나지 않는다 */
export function ShareClose({
  blocked,
  onBlocked,
}: {
  blocked: boolean;
  onBlocked: () => void;
}) {
  return (
    <Link
      to="/"
      className="share-close"
      aria-label="닫기"
      onClick={(event) => {
        if (blocked) {
          event.preventDefault();
          onBlocked();
        }
      }}
    >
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
    </Link>
  );
}

/** 보내는 중에 닫으려 할 때 */
export function LeavingNotice({
  message,
  onStay,
}: {
  message: string;
  onStay: () => void;
}) {
  return (
    <Notice tone="warn">
      <span>{message}</span>
      <button type="button" className="btn small" onClick={onStay}>
        기다리기
      </button>
      <Link to="/" className="btn small">
        그래도 닫기
      </Link>
    </Notice>
  );
}
