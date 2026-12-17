import { useId, useState } from "react";
import type { Participant } from "../api/endpoints";
import type { Pin } from "../collab/pins";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { CategoryIcon } from "../map/CategoryIcon";
import { formatMoment } from "../trip/days";
import { withSubject } from "../text/korean";
import { findTie, type PinRow } from "./pinViews";
import { VoteButton } from "./VoteButton";
import { VoterAvatars } from "./VoterAvatars";
import "./slots.css";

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
}) {
  const id = useId();
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState("");
  const choice = slot.slot?.choice ?? null;
  const chosen = rows.find((row) => row.id === choice?.pinId);
  const picked = new Set(rows.map((row) => row.id));
  const tie = choice === null ? findTie(rows) : [];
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
        <span className="field-label" tabIndex={-1} data-focus-next>
          후보 {rows.length}곳
        </span>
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
                  </span>
                  <VoterAvatars ids={row.voters} participants={participants} />
                </button>
                {canEdit && choice === null && (
                  <div className="slot-actions">
                    <VoteButton
                      voted={row.voters.includes(meId)}
                      label={row.label}
                      onVote={(on) => actions.vote(row.id, on)}
                    />
                    <button
                      type="button"
                      className="btn small"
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

      {canEdit && choice === null && (
        <>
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
          {adding && (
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
                새 장소는 검색이나 붙여넣기로 넣은 뒤, 그 장소 카드에서 이
                자리를 골라요.
              </span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
