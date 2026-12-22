import { useId, useState, type FormEvent } from "react";
import type { VoteEnd } from "../collab/pins";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { deviceOffset, zoneOffset } from "../trip/timeZones";
import {
  defaultVoteEndFields,
  formatVoteEnd,
  parseVoteEndFields,
  voteEndFields,
  type VoteEndFields,
} from "../trip/voteEnd";
import { useRemainingText } from "./useVoteClock";
import "./voteEnd.css";

/**
 * 투표 마감 칸(결정 0097). 후보 탭과 자리 칸이 함께 쓴다.
 * 마감은 여행지 시간대로 적고 보여 준다. 남은 시간만 1분마다 다시 그린다.
 * 편집 권한이면 정하고, 바꾸고, 없앤다. 지난 때는 고를 수 없다.
 * 칸을 연 사이 남이 마감을 바꾸면 알린다. 정하면 내 값이 남는다(한 값이라 나중에 쓴 것이 이긴다).
 */
export function VoteEndBox({
  name,
  end,
  closed,
  canEdit,
  zone,
  now,
  onSet,
}: {
  /** "후보 투표", "‘점심’ 투표". 단추와 칸의 이름에 넣는다 */
  name: string;
  end: VoteEnd | null;
  /** 마감이 지났는지. 화면 전체가 같은 값을 보도록 부르는 쪽이 정한다 */
  closed: boolean;
  canEdit: boolean;
  /** 여행지 시간대 */
  zone: string;
  /** 렌더마다 같은 함수여야 한다 */
  now: () => number;
  onSet: (endsAt: number | null) => void;
}) {
  const id = useId();
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [fields, setFields] = useState<VoteEndFields | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** 칸을 열 때의 마감. 남이 바꿨는지 견준다 */
  const [openedWith, setOpenedWith] = useState<number | null>(null);

  if (end === null && fields === null && !canEdit) {
    return null;
  }

  const open = () => {
    const t = now();
    handoff();
    setProblem(null);
    setOpenedWith(end?.endsAt ?? null);
    // 지난 마감을 다시 열 때는 지난 때 대신 처음 값을 넣는다.
    setFields(
      end !== null && !closed
        ? voteEndFields(end.endsAt, zone)
        : defaultVoteEndFields(t, zone),
    );
  };
  const close = () => {
    handoff();
    setFields(null);
    setProblem(null);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (fields === null) {
      return;
    }
    const ms = parseVoteEndFields(fields, zone);
    if (ms === null) {
      setProblem("날짜와 시각을 골라 주세요.");
      return;
    }
    if (ms <= now()) {
      setProblem("지난 시각이에요. 지금보다 뒤로 골라 주세요.");
      return;
    }
    onSet(ms);
    close();
  };

  const t = now();
  // 이 기기와 여행지의 시계가 다르면 칸에 적는 시각이 여행지 시각이라고 알린다(결정 0095).
  const elsewhere = zoneOffset(t, zone) !== deviceOffset(t);
  const current = end?.endsAt ?? null;
  const changed =
    fields === null || current === openedWith
      ? null
      : current === null
        ? "그사이 다른 사람이 마감을 없앴어요."
        : `그사이 다른 사람이 마감을 바꿨어요. 지금은 ${formatVoteEnd(current, zone, t, deviceOffset(t))} 마감이에요.`;

  return (
    <div
      ref={box}
      className="vote-end"
      role="group"
      aria-label={`${name} 마감`}
    >
      {fields !== null ? (
        <form className="vote-end-form" onSubmit={submit} noValidate>
          <span className="field-label">{name} 마감</span>
          <div className="vote-end-fields">
            <label className="vote-end-field">
              <span className="faint">날짜</span>
              <input
                id={`${id}-date`}
                className="input small"
                type="date"
                value={fields.date}
                aria-invalid={problem !== null}
                aria-describedby={problem ? `${id}-problem` : undefined}
                data-focus-next
                onChange={(e) => setFields({ ...fields, date: e.target.value })}
              />
            </label>
            <label className="vote-end-field">
              <span className="faint">시각</span>
              <input
                className="input small"
                type="time"
                value={fields.time}
                aria-invalid={problem !== null}
                onChange={(e) => setFields({ ...fields, time: e.target.value })}
              />
            </label>
          </div>
          {elsewhere && (
            <span className="faint">
              여행지 시각으로 적어요. 이 기기와 시계가 달라요.
            </span>
          )}
          {changed && (
            <span className="faint" role="status">
              {changed}
            </span>
          )}
          {problem && (
            <span id={`${id}-problem`} className="field-error" role="alert">
              {problem}
            </span>
          )}
          <div className="vote-end-buttons">
            <button type="submit" className="btn small primary">
              정하기
            </button>
            <button type="button" className="btn small" onClick={close}>
              취소
            </button>
            {end !== null && (
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  onSet(null);
                  close();
                }}
              >
                마감 없애기
              </button>
            )}
          </div>
        </form>
      ) : end === null ? (
        <button
          type="button"
          className="btn small vote-end-add"
          aria-label={`${name} 마감 정하기`}
          data-focus-next
          onClick={open}
        >
          투표 마감 정하기
        </button>
      ) : (
        <div className={closed ? "vote-end-line closed" : "vote-end-line"}>
          <ClockIcon />
          <span className="vote-end-text">
            {closed ? (
              <>
                <strong>투표가 마감됐어요</strong>
                <span className="faint">
                  {formatVoteEnd(end.endsAt, zone, t, deviceOffset(t))}에
                  마감했어요.
                </span>
              </>
            ) : (
              <>
                <strong>
                  {formatVoteEnd(end.endsAt, zone, t, deviceOffset(t))} 마감
                </strong>
                <Remaining now={now} endsAt={end.endsAt} />
              </>
            )}
          </span>
          {canEdit && (
            <button
              type="button"
              className="btn small"
              aria-label={`${name} 마감 ${closed ? "다시 열기" : "바꾸기"}`}
              data-focus-next
              onClick={open}
            >
              {closed ? "다시 열기" : "바꾸기"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 남은 시간. 이 조각만 1분마다 다시 그린다 */
function Remaining({ now, endsAt }: { now: () => number; endsAt: number }) {
  return <span className="faint">{useRemainingText(now, endsAt)}</span>;
}

function ClockIcon() {
  return (
    <svg
      className="vote-end-icon"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
