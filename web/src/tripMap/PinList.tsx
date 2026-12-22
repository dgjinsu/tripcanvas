import type { ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import { CategoryIcon } from "../map/CategoryIcon";
import { CommentCountText } from "./CommentCountText";
import { LinkedRow } from "./LinkedRow";
import { LOCATED_TEXT, type PinRow } from "./pinViews";
import { VoteButton } from "./VoteButton";
import { VoterAvatars } from "./VoterAvatars";

/**
 * 핀 목록. 지도에 그릴 수 없는 핀도 여기에는 나온다. 눌러서 고치거나 지울 수 있다(결정 0017).
 * `onVote`를 주면 줄마다 투표 버튼과 투표한 사람을 보여 준다.
 * `dayColor`를 주면 아이콘 대신 그 색 동그라미에 순서 번호를 넣는다(동선).
 * `grip`을 주면 줄 앞에 끌기 손잡이를 둔다.
 * `voteEnded`가 참인 줄은 투표 단추가 `마감`이 된다. `voteNote`는 줄 아래에 적을 투표 마감 글이다(결정 0097).
 */
export function PinList({
  rows,
  label,
  selectedId,
  participants,
  meId,
  dayColor,
  onSelect,
  onRetry,
  onVote,
  voteEnded,
  voteNote,
  grip,
}: {
  rows: readonly PinRow[];
  /** 목록의 이름(접근성) */
  label: string;
  selectedId: string | null;
  participants: readonly Participant[];
  meId: string;
  dayColor?: string;
  onSelect: (id: string) => void;
  onRetry: (row: PinRow) => void;
  /** 없으면 투표 버튼을 두지 않는다(보기 권한) */
  onVote?: (row: PinRow, on: boolean) => void;
  /** 투표가 마감된 줄인지 */
  voteEnded?: (row: PinRow) => boolean;
  /** 줄 아래에 적을 투표 마감 글. 없으면 null이다 */
  voteNote?: (row: PinRow) => string | null;
  /** 줄 앞의 끌기 손잡이 */
  grip?: (row: PinRow) => ReactNode;
}) {
  return (
    <ul className="pin-list" aria-label={label}>
      {rows.map((row, index) => {
        const voted = row.voters.includes(meId);
        const votes = row.status === "candidate" && row.voters.length > 0;
        const endNote = row.status === "candidate" ? voteNote?.(row) : null;
        return (
          <LinkedRow key={row.id} pinId={row.id} className="pin-row">
            {grip?.(row)}
            <button
              type="button"
              className="pin-row-main"
              aria-current={row.id === selectedId ? "true" : undefined}
              onClick={() => onSelect(row.id)}
            >
              {dayColor ? (
                <span
                  className="pin-row-icon pin-row-number"
                  style={{ background: dayColor }}
                >
                  {index + 1}
                </span>
              ) : (
                <span
                  className={
                    row.status === "confirmed"
                      ? "pin-row-icon pin-row-confirmed"
                      : "pin-row-icon"
                  }
                >
                  <CategoryIcon category={row.category} />
                </span>
              )}
              <span className="pin-row-text">
                <strong>{row.label}</strong>
                {row.slot && <span className="faint">{row.slot.note}</span>}
                {row.located !== "ok" && (
                  <span className="faint">{LOCATED_TEXT[row.located]}</span>
                )}
                {endNote && <span className="faint">{endNote}</span>}
                {(votes || row.comments.count > 0) && (
                  <span className="faint">
                    {votes && `${row.voters.length}표`}
                    {votes && row.comments.count > 0 && " · "}
                    {row.comments.count > 0 && (
                      <CommentCountText comments={row.comments} />
                    )}
                  </span>
                )}
              </span>
              <VoterAvatars ids={row.voters} participants={participants} />
            </button>
            {row.located === "error" && (
              <button
                type="button"
                className="btn small"
                aria-label={`${row.label} 다시 찾기`}
                onClick={() => onRetry(row)}
              >
                다시 찾기
              </button>
            )}
            {onVote && row.status === "candidate" && (
              <VoteButton
                voted={voted}
                label={row.label}
                ended={voteEnded?.(row) ?? false}
                onVote={(on) => onVote(row, on)}
              />
            )}
          </LinkedRow>
        );
      })}
    </ul>
  );
}
