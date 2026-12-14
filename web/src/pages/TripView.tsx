import { useCallback, useEffect, useId, useState } from "react";
import { isApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import {
  getInviteCodes,
  getParticipants,
  getTrip,
  type InviteCodes,
  type Participant,
  type Trip,
} from "../api/endpoints";
import type { ParticipantClaims } from "../auth/participantToken";
import { Avatar, Loading, Notice, TopBar } from "../components/ui";
import type { ConnectionState } from "../realtime/tripConnection";
import { useTripConnection } from "../realtime/useTripConnection";
import { formatDate, formatDateRange, tripDays } from "../trip/days";
import { inviteLink } from "../trip/links";

type Loaded<T> =
  | { status: "loading" }
  | { status: "ok"; data: T }
  | { status: "error"; message: string };

interface TripData {
  trip: Trip;
  participants: Participant[];
}

/** 여행 화면. 지도는 아직 없다. 여행 정보, Day 탭, 참여자, 연결 상태를 보여 준다. */
export function TripView({
  tripId,
  token,
  claims,
  onTokenRejected,
}: {
  tripId: string;
  token: string;
  claims: ParticipantClaims;
  /** 서버가 이 토큰을 거절했다. 어떤 토큰인지 함께 알린다. */
  onTokenRejected: (token: string) => void;
}) {
  const rejectToken = useCallback(
    () => onTokenRejected(token),
    [onTokenRejected, token],
  );
  // 기기 저장은 편집 권한일 때만 한다. 보기 연결은 서버가 변경을 받지 않기 때문이다.
  const connection = useTripConnection(
    tripId,
    token,
    claims.role === "EDIT",
    rejectToken,
  );
  const [data, setData] = useState<Loaded<TripData>>({ status: "loading" });
  const [invites, setInvites] = useState<InviteCodes | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([getTrip(tripId, token), getParticipants(tripId, token)]).then(
      ([trip, participants]) =>
        active && setData({ status: "ok", data: { trip, participants } }),
      (error: unknown) => {
        if (!active) {
          return;
        }
        if (isApiError(error, 401)) {
          rejectToken();
          return;
        }
        setData({ status: "error", message: errorMessage(error, "trip") });
      },
    );
    return () => {
      active = false;
    };
  }, [tripId, token, attempt, rejectToken]);

  useEffect(() => {
    let active = true;
    // 초대 코드는 만든 사람의 세션으로만 받는다. 손님이면 401이나 403이라 링크 칸을 숨긴다.
    getInviteCodes(tripId).then(
      (codes) => active && setInvites(codes),
      () => active && setInvites(null),
    );
    return () => {
      active = false;
    };
  }, [tripId]);

  const readOnly = claims.role === "VIEW" || connection.readOnly;
  const trip = data.status === "ok" ? data.data.trip : null;

  return (
    <div className="page">
      <TopBar
        end={
          data.status === "ok" ? (
            <div className="avatars" aria-hidden="true">
              {data.data.participants.map((p) => (
                <Avatar key={p.id} nickname={p.nickname} color={p.color} />
              ))}
            </div>
          ) : undefined
        }
      >
        {trip !== null && (
          <span className="row">
            <span aria-hidden="true" className="faint">
              /
            </span>
            <strong>{trip.title}</strong>
          </span>
        )}
      </TopBar>
      <main className="content">
        <ConnectionBadge state={connection} />
        {readOnly && (
          <Notice>보기 전용으로 들어왔어요. 내용을 볼 수만 있어요.</Notice>
        )}
        {data.status === "loading" && (
          <Loading label="여행 정보를 불러오는 중이에요." />
        )}
        {data.status === "error" && (
          <Notice tone="warn">
            <span>{data.message}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setData({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {data.status === "ok" && (
          <>
            <TripSummaryCard trip={data.data.trip} />
            <ParticipantsCard
              participants={data.data.participants}
              meId={claims.participantId}
            />
            {invites !== null && <InviteCard codes={invites} />}
          </>
        )}
      </main>
    </div>
  );
}

const CONNECTION_TEXT: Record<
  ConnectionState["status"],
  { text: string; tone: "ok" | "warn" | "danger" | "" }
> = {
  connecting: { text: "연결하는 중이에요", tone: "" },
  connected: { text: "여행 문서를 맞추는 중이에요", tone: "" },
  synced: { text: "실시간으로 연결됐어요", tone: "ok" },
  disconnected: {
    text: "연결이 끊겼어요. 다시 연결하는 중이에요",
    tone: "warn",
  },
  unavailable: {
    text: "서버가 여행 문서를 열지 못했어요. 다시 시도하는 중이에요",
    tone: "warn",
  },
  rejected: { text: "실시간 서버가 연결을 거절했어요", tone: "danger" },
};

function ConnectionBadge({ state }: { state: ConnectionState }) {
  const { text, tone } = CONNECTION_TEXT[state.status];
  return (
    <div className="row" role="status" aria-label="연결 상태">
      <span className={`chip ${tone}`}>
        <span className="dot" aria-hidden="true" />
        {text}
      </span>
      {(state.status === "disconnected" || state.status === "unavailable") &&
        state.localLoaded && (
          <span className="faint">이 기기에 저장된 내용은 그대로 있어요.</span>
        )}
    </div>
  );
}

function TripSummaryCard({ trip }: { trip: Trip }) {
  const id = useId();
  const days = tripDays(trip.startDate, trip.endDate);
  const [selected, setSelected] = useState(1);
  const day = days.find((d) => d.number === selected) ?? days[0];

  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <div>
        <h1 id={`${id}-title`} className="page-title">
          {trip.title}
        </h1>
        <p className="row sub">
          <span>{formatDateRange(trip.startDate, trip.endDate)}</span>
          <span aria-hidden="true">·</span>
          <span>{trip.region}</span>
        </p>
      </div>
      <div className="tabs" role="tablist" aria-label="Day">
        {days.map((d) => (
          <button
            key={d.number}
            type="button"
            role="tab"
            id={`${id}-tab-${d.number}`}
            aria-selected={d.number === day?.number}
            aria-controls={`${id}-panel`}
            className="tab"
            onClick={() => setSelected(d.number)}
          >
            Day {d.number}
          </button>
        ))}
      </div>
      {day !== undefined && (
        <div
          id={`${id}-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${day.number}`}
          className="notice"
        >
          <strong>
            Day {day.number} · {formatDate(day.date)}
          </strong>
          <span>아직 넣은 장소가 없어요.</span>
        </div>
      )}
    </section>
  );
}

function ParticipantsCard({
  participants,
  meId,
}: {
  participants: Participant[];
  meId: string;
}) {
  const id = useId();
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="section-title">
        참여자 {participants.length}명
      </h2>
      <ul className="people">
        {participants.map((p) => (
          <li key={p.id}>
            <Avatar nickname={p.nickname} color={p.color} />
            <span>{p.nickname}</span>
            {p.owner && <span className="chip">만든 사람</span>}
            {p.id === meId && <span className="chip accent">나</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function InviteCard({ codes }: { codes: InviteCodes }) {
  const id = useId();
  const origin = window.location.origin;
  return (
    <section className="card" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="section-title">
        초대 링크
      </h2>
      <InviteRow
        label="편집용 링크"
        hint="받은 사람이 같이 고칠 수 있어요."
        url={inviteLink(origin, codes.edit)}
      />
      <InviteRow
        label="보기용 링크"
        hint="받은 사람은 보기만 할 수 있어요."
        url={inviteLink(origin, codes.view)}
      />
    </section>
  );
}

function InviteRow({
  label,
  hint,
  url,
}: {
  label: string;
  hint: string;
  url: string;
}) {
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);

  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <div className="invite-row">
      <span>
        <strong>{label}</strong> <span className="faint">{hint}</span>
      </span>
      <div className="row">
        <input
          className="input"
          readOnly
          value={url}
          aria-label={label}
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="btn primary"
          onClick={() => void copy()}
        >
          {copied === "done" ? "복사했어요" : `${label} 복사`}
        </button>
      </div>
      {copied === "failed" && (
        <span className="field-error">
          복사하지 못했어요. 링크를 직접 골라 복사해 주세요.
        </span>
      )}
    </div>
  );
}
