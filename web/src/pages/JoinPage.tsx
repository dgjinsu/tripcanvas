import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router";
import { isApiError } from "../api/client";
import { errorMessage } from "../api/errorMessages";
import { inviteProblem, type LinkProblem } from "../auth/linkProblem";
import {
  getInvite,
  joinInvite,
  type InviteInfo,
  type JoinRequest,
  type Participant,
} from "../api/endpoints";
import {
  findTripIdByInviteCode,
  readUsableToken,
  saveJoin,
} from "../auth/tokenStorage";
import { ConsentNote, SiteFooter } from "../components/SiteFooter";
import { Avatar, Loading, Notice, TopBar } from "../components/ui";
import { availableColors, PARTICIPANT_COLORS, sameColor } from "../trip/colors";
import { formatDateRange } from "../trip/days";
import { findSameNickname, rejoinCandidates } from "../trip/participants";
import { withTopic } from "../text/korean";
import { NICKNAME_MAX, nicknameError } from "../trip/tripForm";
import { LinkErrorPage } from "./LinkErrorPage";
import type { JoinRedirectState } from "./TripPage";

type InviteState =
  | { status: "loading" }
  | { status: "ok"; invite: InviteInfo }
  /** 없거나 만료된 링크. 다시 시도해도 같다. */
  | { status: "gone"; problem: LinkProblem }
  | { status: "error"; message: string };

/** `/join/{code}`. 초대 링크로 들어오는 화면(F-02, 결정 0009). */
export function JoinPage() {
  const { code = "" } = useParams();
  return <JoinGate key={code} code={code} />;
}

function hasUsableToken(tripId: string): boolean {
  return readUsableToken(localStorage, tripId, Date.now()) !== null;
}

function JoinGate({ code }: { code: string }) {
  const location = useLocation();
  const redirect = location.state as JoinRedirectState | null;
  // 이 코드로 들어온 적이 있고 토큰이 살아 있으면 서버에 묻지 않고 바로 여행으로 간다.
  const [knownTripId] = useState(() => {
    const tripId = findTripIdByInviteCode(localStorage, code);
    return tripId !== null && hasUsableToken(tripId) ? tripId : null;
  });
  const [state, setState] = useState<InviteState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (knownTripId !== null) {
      return;
    }
    let active = true;
    getInvite(code).then(
      (invite) => active && setState({ status: "ok", invite }),
      (error: unknown) => {
        if (!active) {
          return;
        }
        const problem = inviteProblem(error);
        setState(
          problem !== null
            ? { status: "gone", problem }
            : { status: "error", message: errorMessage(error, "invite") },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [code, attempt, knownTripId]);

  if (knownTripId !== null) {
    return <Navigate to={`/trips/${knownTripId}`} replace />;
  }
  if (state.status === "ok" && hasUsableToken(state.invite.trip.id)) {
    return <Navigate to={`/trips/${state.invite.trip.id}`} replace />;
  }
  if (state.status === "gone") {
    return <LinkErrorPage problem={state.problem} />;
  }

  return (
    <div className="page">
      <TopBar />
      <main className="content narrow">
        {state.status === "loading" && (
          <Loading label="초대 정보를 불러오는 중이에요." />
        )}
        {state.status === "error" && (
          <Notice tone="warn">
            <span>{state.message}</span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setState({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </button>
          </Notice>
        )}
        {state.status === "ok" && (
          <JoinForm
            code={code}
            invite={state.invite}
            expired={redirect?.reason === "expired"}
            rejectedId={redirect?.rejectedId ?? null}
            onInviteChanged={(invite) => setState({ status: "ok", invite })}
          />
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

type Mode = "new" | "rejoin";

function JoinForm({
  code,
  invite,
  expired,
  rejectedId,
  onInviteChanged,
}: {
  code: string;
  invite: InviteInfo;
  expired: boolean;
  /** 서버가 거절한 토큰의 참여자. 참여자 목록에 없으면 만든 사람이 내보낸 것이다 */
  rejectedId: string | null;
  onInviteChanged: (invite: InviteInfo) => void;
}) {
  const id = useId();
  const navigate = useNavigate();
  const { trip, role, participants, pinCount } = invite;
  /**
   * 서버가 이미 쓰는 색이라고 거절한 색. 참여자 목록을 다시 받을 때까지만 쓰는 색으로 본다.
   * 지금 있는 사람만 색을 차지하므로(결정 0091) 다시 받은 목록이 맞다. 그사이 주인이 나갔으면 다시 고를 수 있다.
   * 목록을 받지 못하면 그대로 두어 같은 색을 또 보내지 않는다.
   */
  const [refusedColors, setRefusedColors] = useState<readonly string[]>([]);
  const freeColors = availableColors([
    ...participants,
    ...refusedColors.map((color) => ({ color })),
  ]);
  // 만든 사람은 카카오 로그인으로 들어오므로 이름 고르기에서 뺀다(결정 0009).
  const pickable = rejoinCandidates(participants);

  // 내보낸 사람은 고를 이름이 없다. 남의 이름을 고르게 하지 않고 새 이름으로 들어오게 한다(결정 0036).
  const removed =
    rejectedId !== null && !participants.some((p) => p.id === rejectedId);

  const [mode, setMode] = useState<Mode>(
    !removed && (expired || freeColors.length === 0) ? "rejoin" : "new",
  );
  const nameInput = useRef<HTMLInputElement>(null);
  // 마우스를 쓰는 기기에서는 바로 이름을 칠 수 있게 한다. 휴대폰에서는 키보드가 초대 내용을 가린다.
  useEffect(() => {
    if (window.matchMedia?.("(pointer: fine)").matches) {
      nameInput.current?.focus();
    }
  }, []);
  const [nickname, setNickname] = useState("");
  const [chosenColor, setChosenColor] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  /** "처음 왔어요"에 이미 있는 이름을 넣었을 때 한 번 묻는다(결정 0009). */
  const [sameName, setSameName] = useState<Participant | null>(null);

  // 고른 색을 그 사이 다른 사람이 쓰면 남은 첫 색으로 바꿔 보여 준다.
  const color =
    chosenColor !== null &&
    freeColors.some((c) => sameColor(c.value, chosenColor))
      ? chosenColor
      : (freeColors[0]?.value ?? null);
  const nameError =
    submitted && mode === "new" ? nicknameError(nickname) : null;
  const takenNames = PARTICIPANT_COLORS.filter(
    (c) => !freeColors.some((f) => f.value === c.value),
  ).map((c) => c.name);

  const send = async (request: JoinRequest) => {
    setSending(true);
    setServerError(null);
    try {
      const joined = await joinInvite(code, request);
      saveJoin(localStorage, joined.tripId, joined.participantToken, code);
      void navigate(`/trips/${joined.tripId}`, { replace: true });
    } catch (error) {
      setSending(false);
      setServerError(errorMessage(error, "join"));
      if (isApiError(error, 409)) {
        // 색이 바뀌었다. 최신 참여자와 색을 다시 받는다. 받으면 그 목록을 따른다.
        getInvite(code).then(
          (next) => {
            setRefusedColors([]);
            onInviteChanged(next);
          },
          () => undefined,
        );
        if (error.code === "COLOR_TAKEN" && "color" in request) {
          setRefusedColors((colors) => [...colors, request.color]);
        }
        if (error.code === "NO_COLOR_LEFT") {
          setMode("rejoin");
        }
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitted(true);
    if (mode === "rejoin") {
      if (pickedId !== null) {
        void send({ participantId: pickedId });
      } else {
        event.currentTarget
          .querySelector<HTMLInputElement>('.pick input[type="radio"]')
          ?.focus();
      }
      return;
    }
    if (nicknameError(nickname) !== null) {
      nameInput.current?.focus();
      return;
    }
    if (color === null) {
      return;
    }
    const trimmed = nickname.trim();
    const existing = findSameNickname(pickable, trimmed);
    if (existing !== undefined && sameName === null) {
      setSameName(existing);
      return;
    }
    void send({ nickname: trimmed, color });
  };

  const enterLabel =
    role === "EDIT" ? "편집자로 입장하기" : "보기 전용으로 입장하기";

  return (
    <form
      className="card"
      noValidate
      onSubmit={handleSubmit}
      aria-labelledby={`${id}-title`}
    >
      <div>
        <p className="faint">초대받은 여행이에요</p>
        <h1 id={`${id}-title`} className="page-title">
          {trip.title}
        </h1>
      </div>
      <div className="row">
        <span className="chip">
          {formatDateRange(trip.startDate, trip.endDate)}
        </span>
        <span className="chip">{trip.region}</span>
        <span className="chip">장소 {pinCount}곳</span>
        <span className="chip">{participants.length}명 참여 중</span>
      </div>
      {role === "VIEW" && (
        <Notice>보기용 링크예요. 들어가면 내용을 볼 수만 있어요.</Notice>
      )}
      {expired && (
        <Notice tone="warn">
          {removed
            ? "참여자에서 빠져서 더 볼 수 없어요. 다시 들어오려면 새 이름을 적어 주세요."
            : "이 기기의 입장 정보가 끝났어요. 내 이름을 골라 다시 들어와 주세요."}
        </Notice>
      )}

      <div className="segment" role="group" aria-label="들어오는 방법">
        <button
          type="button"
          aria-pressed={mode === "new"}
          onClick={() => {
            setMode("new");
            setServerError(null);
          }}
        >
          처음 왔어요
        </button>
        <button
          type="button"
          aria-pressed={mode === "rejoin"}
          onClick={() => {
            setMode("rejoin");
            setServerError(null);
          }}
        >
          전에 들어왔어요
        </button>
      </div>

      {mode === "new" && freeColors.length === 0 && (
        <Notice tone="warn">
          자리가 다 찼어요. 전에 들어왔다면 내 이름을 골라 주세요.
        </Notice>
      )}

      {mode === "new" && freeColors.length > 0 && (
        <>
          <div className="field">
            <label htmlFor={`${id}-name`}>지도에 보일 이름</label>
            <input
              ref={nameInput}
              id={`${id}-name`}
              className="input"
              value={nickname}
              maxLength={NICKNAME_MAX}
              placeholder="예: 준호"
              autoComplete="nickname"
              aria-invalid={nameError !== null}
              aria-describedby={
                nameError !== null ? `${id}-name-error` : undefined
              }
              onChange={(e) => {
                setNickname(e.target.value);
                setSameName(null);
              }}
            />
            {nameError !== null && (
              <span id={`${id}-name-error`} className="field-error">
                {nameError}
              </span>
            )}
          </div>
          <fieldset className="field plain">
            <legend>내 색</legend>
            <div className="swatches">
              {PARTICIPANT_COLORS.map((c) => {
                const free = freeColors.some((f) => f.value === c.value);
                return (
                  <label
                    key={c.value}
                    className="swatch"
                    style={{ background: c.value }}
                    title={free ? c.name : `${c.name}(쓰는 중)`}
                  >
                    <input
                      type="radio"
                      name={`${id}-color`}
                      value={c.value}
                      checked={color !== null && sameColor(color, c.value)}
                      disabled={!free}
                      aria-label={free ? c.name : `${c.name}, 이미 쓰는 색`}
                      onChange={() => setChosenColor(c.value)}
                    />
                  </label>
                );
              })}
            </div>
            {takenNames.length > 0 && (
              <span className="faint">
                {withTopic(takenNames.join(", "))} 이미 다른 사람이 쓰고 있어요.
              </span>
            )}
          </fieldset>
          {sameName !== null && (
            <Notice tone="warn">
              <span>
                &lsquo;{sameName.nickname}&rsquo; 이름이 이미 있어요. 전에
                들어왔나요?
              </span>
              <span className="row">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setMode("rejoin");
                    setPickedId(sameName.id);
                    setSameName(null);
                  }}
                >
                  네, 제 이름이에요
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={sending || color === null}
                  onClick={() => {
                    if (color !== null) {
                      void send({ nickname: nickname.trim(), color });
                    }
                  }}
                >
                  아니요, 새로 들어갈게요
                </button>
              </span>
            </Notice>
          )}
        </>
      )}

      {mode === "rejoin" && (
        <fieldset className="field plain">
          <legend>내 이름을 골라 주세요</legend>
          {pickable.length === 0 ? (
            <p className="sub">
              아직 들어온 사람이 없어요. &lsquo;처음 왔어요&rsquo;로 들어와
              주세요.
            </p>
          ) : (
            <ul className="pick-list">
              {pickable.map((p) => (
                <li key={p.id}>
                  <label className="pick">
                    <input
                      type="radio"
                      name={`${id}-participant`}
                      value={p.id}
                      checked={pickedId === p.id}
                      onChange={() => setPickedId(p.id)}
                    />
                    <Avatar nickname={p.nickname} color={p.color} />
                    <span>{p.nickname}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {submitted && pickedId === null && pickable.length > 0 && (
            <span className="field-error">이름을 하나 골라 주세요.</span>
          )}
        </fieldset>
      )}

      {serverError !== null && <Notice tone="danger">{serverError}</Notice>}

      <div className="stack">
        <button
          type="submit"
          className="btn primary large"
          disabled={
            sending ||
            sameName !== null ||
            (mode === "new" ? freeColors.length === 0 : pickable.length === 0)
          }
        >
          {sending ? "들어가는 중이에요" : enterLabel}
        </button>
        <p className="faint center">
          로그인 없이 들어가요. 이 기기가 이름을 기억해요.
        </p>
        <ConsentNote action="들어가면" center />
      </div>
    </form>
  );
}
