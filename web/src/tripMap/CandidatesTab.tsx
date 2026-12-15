import { useState, type ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import { CATEGORIES, type Category } from "../collab/pins";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { withSubject } from "../text/korean";
import { PinList } from "./PinList";
import { findTie, type PinRow } from "./pinViews";

/**
 * 후보 탭(시안 W20-Candidates). 득표순 후보, 카테고리 필터, "동점이에요" 카드.
 * 아래에 Day를 정하지 않은 확정 장소를 둔다. Day가 있는 확정 장소는 Day 탭에 나온다.
 * `unscheduledGrip`을 주면 Day를 정하지 않은 확정 장소에 끌기 손잡이를 둔다. Day 탭으로 끌어 넣는다(F-07).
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
  const tie = findTie(shown);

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
