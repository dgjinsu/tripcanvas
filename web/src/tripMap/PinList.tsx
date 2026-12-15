import type { ReactNode } from "react";
import type { Participant } from "../api/endpoints";
import { CategoryIcon } from "../map/CategoryIcon";
import type { PinRow } from "./pinViews";
import { VoterAvatars } from "./VoterAvatars";

const LOCATED_TEXT = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
} as const;

/**
 * 핀 목록. 지도에 그릴 수 없는 핀도 여기에는 나온다. 눌러서 고치거나 지울 수 있다(결정 0017).
 * `onVote`를 주면 줄마다 투표 버튼과 투표한 사람을 보여 준다.
 * `dayColor`를 주면 아이콘 대신 그 색 동그라미에 순서 번호를 넣는다(동선).
 * `grip`을 주면 줄 앞에 끌기 손잡이를 둔다.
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
  /** 줄 앞의 끌기 손잡이 */
  grip?: (row: PinRow) => ReactNode;
}) {
  return (
    <ul className="pin-list" aria-label={label}>
      {rows.map((row, index) => {
        const voted = row.voters.includes(meId);
        return (
          <li key={row.id} className="pin-row">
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
                {row.located !== "ok" && (
                  <span className="faint">{LOCATED_TEXT[row.located]}</span>
                )}
                {row.status === "candidate" && row.voters.length > 0 && (
                  <span className="faint">{row.voters.length}표</span>
                )}
              </span>
              <VoterAvatars ids={row.voters} participants={participants} />
            </button>
            {row.located === "error" && (
              <button
                type="button"
                className="btn small"
                onClick={() => onRetry(row)}
              >
                다시 찾기
              </button>
            )}
            {onVote && row.status === "candidate" && (
              <button
                type="button"
                className={voted ? "btn small vote voted" : "btn small vote"}
                aria-pressed={voted}
                aria-label={`${row.label}에 ${voted ? "투표함" : "투표"}`}
                onClick={() => onVote(row, !voted)}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    d="M5 12.5l4.5 4.5L19 7.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                {voted ? "투표함" : "투표"}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
