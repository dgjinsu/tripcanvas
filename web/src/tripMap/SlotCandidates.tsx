import { useId, useState, type ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import type { Pin } from "../collab/pins";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { CategoryIcon } from "../map/CategoryIcon";
import { formatMoment } from "../trip/days";
import { withSubject } from "../text/korean";
import { findTie, type PinRow } from "./pinViews";
import { voteResult, withCopula } from "./voteEndViews";
import { VoteButton } from "./VoteButton";
import { VoterAvatars } from "./VoterAvatars";
import "./slots.css";
import "./voteEnd.css";

/** 자리의 후보가 될 수 있는 장소 */
export interface SlotOption {
  id: string;
  label: string;
  category: Pin["category"];
}

export interface SlotActions {
  vote: (pinId: string, on: boolean) => void;
  /** 후보로 넣거나 뺀다 */
  pick: (slotId: string, pinId: string, on: boolean) => void;
  choose: (slotId: string, pinId: string) => void;
  /** 화면이 본 장소로 정해져 있을 때만 되돌린다 */
  clear: (slotId: string, pinId: string) => void;
  open: (pinId: string) => void;
}

/** 장소가 이보다 많으면 이름으로 거르는 칸을 둔다 */
const FILTER_FROM = 8;

/**
 * 자리의 후보를 보고 투표하고 하나로 정한다(결정 0062). 자리 카드와 '정할 것' 목록이 함께 쓴다.
 * 표는 장소의 표다. 다른 곳에서 누른 표도 여기에 나온다.
 * 정하지 않은 자리에는 투표 마감 칸(`voteEnd`)을 둔다. 마감됐으면(`ended`) 후보를 넣고 빼지 않고,
 * 1등을 알려 정하기를 권한다. 저절로 정하지 않는다(결정 0097).
 */
export function SlotCandidates({
  slot,
  title,
  rows,
  options,
  elsewhere,
  participants,
  meId,
  canEdit,
  actions,
  voteEnd,
  ended = false,
  voteEnded,
  voteNote,
}: {
  /** 자리 핀 */
  slot: Pin;
  title: string;
  /** 후보. 득표순이다 */
  rows: readonly PinRow[];
  options: readonly SlotOption[];
  /** 후보가 이미 다른 자리에도 있으면 그 글 */
  elsewhere: (pinId: string) => string | null;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  actions: SlotActions;
  /** 이 자리의 투표 마감 칸 */
  voteEnd?: ReactNode;
  /** 이 자리의 투표가 마감됐는지 */
  ended?: boolean;
  /** 이 후보의 투표가 마감됐는지. 먼저 끝나는 다른 자리를 따를 수 있다 */
  voteEnded?: (pinId: string) => boolean;
  /** 후보 줄에 적을 투표 마감 글 */
  voteNote?: (pinId: string) => string | null;
}) {
  const id = useId();
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("");
  const choice = slot.slot?.choice ?? null;
  const chosen = rows.find((row) => row.id === choice?.pinId);
  const picked = new Set(rows.map((row) => row.id));
  const tie = choice === null && !ended ? findTie(rows) : [];
  const result = choice === null && ended ? voteResult(rows) : null;
  const top = result?.kind === "top" ? result.row.id : null;
  const words = filter.trim().toLowerCase();
  const shown = options.filter((o) => o.label.toLowerCase().includes(words));
  const by = participants.find((p) => p.id === choice?.by);

  return (
    <div ref={box} className="pin-section slot-candidates">
      {choice && chosen ? (
        <div
          className="slot-chosen"
          role="group"
          aria-label="정한 장소"
          tabIndex={-1}
          data-focus-next
        >
          <strong>{chosen.label}</strong>
          <span className="faint">
            {by ? withSubject(by.nickname) : "누군가"}{" "}
            {choice.at !== null && `${formatMoment(choice.at)}에 `}
            이곳으로 정했어요.
          </span>
          {canEdit && (
            <button
              type="button"
              className="btn small"
              onClick={() => {
                handoff();
                actions.clear(slot.id, choice.pinId);
              }}
            >
              결정 되돌리기
            </button>
          )}
        </div>
      ) : (
        <div className="row spread">
          <span className="field-label" tabIndex={-1} data-focus-next>
            후보 {rows.length}곳
          </span>
          {canEdit && !ended && (
            <button
              type="button"
              className="btn small slot-add-toggle"
              aria-expanded={adding}
              onClick={() => {
                setFilter("");
                setAdding(!adding);
              }}
            >
              {adding ? "다 골랐어요" : "후보 고르기"}
            </button>
          )}
        </div>
      )}

      {choice === null && voteEnd}

      {canEdit && choice === null && adding && !ended && (
        <div className="slot-options" role="group" aria-label="넣을 장소">
          {options.length > FILTER_FROM && (
            <input
              id={`${id}-filter`}
              className="input"
              value={filter}
              aria-label="장소 이름으로 거르기"
              placeholder="이름으로 찾기"
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          <div className="category-picks">
            {shown.map((option) => (
              <button
                key={option.id}
                type="button"
                className="category-pick"
                aria-pressed={picked.has(option.id)}
                onClick={() =>
                  actions.pick(slot.id, option.id, !picked.has(option.id))
                }
              >
                <CategoryIcon category={option.category} />
                <span className="slot-option-name">{option.label}</span>
              </button>
            ))}
          </div>
          {options.length > 0 && shown.length === 0 && (
            <span className="faint">그런 이름의 장소가 없어요.</span>
          )}
          <span className="faint">
            새 장소는 검색이나 붙여넣기로 넣은 뒤, 그 장소 카드에서 이 자리를
            골라요.
          </span>
        </div>
      )}

      {result && (
        <div className="vote-result" role="status">
          {result.kind === "top" && (
            <>
              <strong>{withCopula(`1등은 ${result.row.label}`)}.</strong>
              <span>
                {result.row.voters.length}표를 받았어요.
                {canEdit && " ‘이곳으로 정하기’로 정해 주세요."}
              </span>
            </>
          )}
          {result.kind === "tie" && (
            <>
              <strong>
                {withSubject(result.rows.map((row) => row.label).join(", "))}{" "}
                {result.rows[0]?.voters.length}표로 동점이에요.
              </strong>
              {canEdit && <span>하나를 골라 정해 주세요.</span>}
            </>
          )}
          {result.kind === "none" && (
            <>
              <strong>표가 없어요.</strong>
              {canEdit && <span>직접 고르거나 마감을 다시 정해 주세요.</span>}
            </>
          )}
        </div>
      )}

      {tie.length > 0 && (
        <span className="slot-tie" role="status">
          {withSubject(tie.map((row) => row.label).join(", "))}{" "}
          {tie[0]?.voters.length}표로 동점이에요.
        </span>
      )}

      {rows.length > 0 ? (
        <ul className="slot-list" aria-label={`${title} 후보`}>
          {rows.map((row) => {
            const other = elsewhere(row.id);
            const endNote = voteNote?.(row.id);
            return (
              <li
                key={row.id}
                className={
                  row.id === choice?.pinId ? "slot-item chosen" : "slot-item"
                }
              >
                <button
                  type="button"
                  className="pin-row-main"
                  onClick={() => actions.open(row.id)}
                >
                  <span className="pin-row-icon">
                    <CategoryIcon category={row.category} />
                  </span>
                  <span className="pin-row-text">
                    <strong>{row.label}</strong>
                    <span className="faint">
                      {row.voters.length}표{other && ` · ${other}`}
                    </span>
                    {endNote && <span className="faint">{endNote}</span>}
                  </span>
                  <VoterAvatars ids={row.voters} participants={participants} />
                </button>
                {canEdit && choice === null && (
                  <div className="slot-actions">
                    <VoteButton
                      voted={row.voters.includes(meId)}
                      label={row.label}
                      ended={voteEnded?.(row.id) ?? false}
                      onVote={(on) => actions.vote(row.id, on)}
                    />
                    <button
                      type="button"
                      className={
                        row.id === top ? "btn small primary" : "btn small"
                      }
                      aria-label={`${row.label} 이곳으로 정하기`}
                      onClick={() => {
                        handoff();
                        setAdding(false);
                        actions.choose(slot.id, row.id);
                      }}
                    >
                      이곳으로 정하기
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <span className="faint">
          {canEdit
            ? "아직 후보가 없어요. 넣어 둔 장소에서 골라 주세요."
            : "아직 후보가 없어요."}
        </span>
      )}
    </div>
  );
}
