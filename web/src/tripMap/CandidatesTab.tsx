import { useState, type ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import { CATEGORIES, type Category } from "../collab/pins";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { withSubject } from "../text/korean";
import { PinList } from "./PinList";
import { findTie, type PinRow } from "./pinViews";
import { voteResult, withCopula } from "./voteEndViews";
import "./voteEnd.css";

/**
 * 후보 탭(시안 W20-Candidates). 득표순 후보, 카테고리 필터, "동점이에요" 카드.
 * 아래에 Day를 정하지 않은 확정 장소를 둔다. Day가 있는 확정 장소는 Day 탭에 나온다.
 * `unscheduledGrip`을 주면 Day를 정하지 않은 확정 장소에 끌기 손잡이를 둔다. Day 탭으로 끌어 넣는다(F-07).
 * `voteEnd`는 맨 위에 두는 투표 마감 칸이다. 마감됐으면(`ended`) 1등을 알리고 확정을 권한다. 저절로 확정하지 않는다(결정 0097).
 */
export function CandidatesTab({
  candidates,
  unscheduled,
  selectedId,
  participants,
  meId,
  canEdit,
  onSelect,
  onRetry,
  onVote,
  unscheduledGrip,
  voteEnd,
  ended = false,
  voteEnded,
  voteNote,
  followsList,
}: {
  /** buildCandidateRows의 결과. 득표순이다 */
  candidates: readonly PinRow[];
  /** Day가 없는 확정 핀 */
  unscheduled: readonly PinRow[];
  selectedId: string | null;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  onSelect: (id: string) => void;
  onRetry: (row: PinRow) => void;
  onVote: (row: PinRow, on: boolean) => void;
  unscheduledGrip?: (row: PinRow) => ReactNode;
  /** 후보 목록의 투표 마감 칸 */
  voteEnd?: ReactNode;
  /** 후보 목록의 투표가 마감됐는지 */
  ended?: boolean;
  /** 투표가 마감된 줄인지. 자리의 후보는 자리의 마감을 따른다 */
  voteEnded?: (row: PinRow) => boolean;
  /** 줄 아래에 적을 투표 마감 글 */
  voteNote?: (row: PinRow) => string | null;
  /** 후보 목록의 마감을 따르는 줄인지. 자리의 후보는 1등을 셀 때 뺀다 */
  followsList?: (row: PinRow) => boolean;
}) {
  const [filter, setFilter] = useState<Category | null>(null);
  // 목록에 있는 카테고리만 필터로 보여 준다. 고른 카테고리가 사라져도 버튼은 남겨서 풀 수 있게 한다.
  const present = CATEGORIES.filter(
    (category) =>
      category === filter || candidates.some((r) => r.category === category),
  );
  const shown =
    filter === null
      ? candidates
      : candidates.filter((row) => row.category === filter);
  // 마감 뒤에는 아래 결과 카드가 동점을 알린다.
  const tie = ended ? [] : findTie(shown);
  const result = voteResult(
    followsList ? candidates.filter(followsList) : candidates,
  );

  if (candidates.length === 0 && unscheduled.length === 0) {
    return (
      <p className="faint">
        아직 넣은 장소가 없어요. 장소를 찾거나 지도를 우클릭하거나 길게 눌러
        넣어 보세요.
      </p>
    );
  }

  return (
    <>
      {candidates.length > 0 && voteEnd}

      {ended && candidates.length > 0 && (
        <div className="vote-result" role="status">
          {result.kind === "top" && (
            <>
              <strong>{withCopula(`1등은 ${result.row.label}`)}.</strong>
              <span>
                {result.row.voters.length}표를 받았어요.
                {canEdit && " 표가 많은 곳부터 확정해 주세요."}
              </span>
              <button
                type="button"
                className="btn small"
                onClick={() => onSelect(result.row.id)}
              >
                {result.row.label} 보기
              </button>
            </>
          )}
          {result.kind === "tie" && (
            <>
              <strong>
                {withSubject(result.rows.map((row) => row.label).join(", "))}{" "}
                {result.rows[0]?.voters.length}표로 동점이에요.
              </strong>
              {canEdit && <span>하나를 골라 확정해 주세요.</span>}
            </>
          )}
          {result.kind === "none" && (
            <>
              <strong>표가 없어요.</strong>
              {canEdit && <span>확정할 곳을 직접 골라 주세요.</span>}
            </>
          )}
        </div>
      )}

      {present.length > 1 && (
        <div className="category-picks" role="group" aria-label="카테고리">
          <button
            type="button"
            className="category-pick"
            aria-pressed={filter === null}
            onClick={() => setFilter(null)}
          >
            전체
          </button>
          {present.map((category) => (
            <button
              key={category}
              type="button"
              className="category-pick"
              aria-pressed={filter === category}
              onClick={() => setFilter(category)}
            >
              <CategoryIcon category={category} />
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
      )}

      {tie.length > 0 && (
        <div className="tie-card" role="status">
          <strong>동점이에요</strong>
          <span>
            {withSubject(tie.map((row) => row.label).join(", "))}{" "}
            {tie[0]?.voters.length}표로 같아요.
          </span>
          <span className="faint">하나를 골라 확정해 주세요.</span>
        </div>
      )}

      {shown.length > 0 ? (
        <PinList
          rows={shown}
          label="후보 목록"
          selectedId={selectedId}
          participants={participants}
          meId={meId}
          onSelect={onSelect}
          onRetry={onRetry}
          {...(canEdit ? { onVote } : {})}
          {...(voteEnded ? { voteEnded } : {})}
          {...(voteNote ? { voteNote } : {})}
        />
      ) : (
        <p className="faint">
          {candidates.length === 0
            ? "남은 후보가 없어요."
            : "이 카테고리의 후보가 없어요."}
        </p>
      )}

      {unscheduled.length > 0 && (
        <>
          <strong className="list-title">Day를 정하지 않은 확정 장소</strong>
          <PinList
            rows={unscheduled}
            label="Day를 정하지 않은 확정 장소"
            selectedId={selectedId}
            participants={participants}
            meId={meId}
            onSelect={onSelect}
            onRetry={onRetry}
            {...(unscheduledGrip ? { grip: unscheduledGrip } : {})}
          />
          {unscheduledGrip && (
            <span className="faint">
              Day 탭으로 끌어 넣거나 장소를 눌러 Day를 골라요.
            </span>
          )}
        </>
      )}
    </>
  );
}
