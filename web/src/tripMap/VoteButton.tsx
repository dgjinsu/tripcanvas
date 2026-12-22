/**
 * 투표 단추. 체크 아이콘에 `투표`, 내가 투표했으면 채운 `투표함`이다(design-rules.md의 '화면 글과 범위').
 * 투표가 마감됐으면 `마감`으로 바뀌고 눌리지 않는다. 내가 투표했으면 채운 채로 둔다(결정 0097).
 */
export function VoteButton({
  voted,
  label,
  hint,
  ended = false,
  onVote,
}: {
  voted: boolean;
  /** 목록처럼 장소가 여럿인 자리에서 단추 이름에 넣을 장소 이름 */
  label?: string;
  /** 단축키를 알리는 툴팁 */
  hint?: string | undefined;
  /** 투표가 마감됐는지 */
  ended?: boolean;
  onVote: (on: boolean) => void;
}) {
  const text = ended ? "마감" : voted ? "투표함" : "투표";
  const name = ended
    ? `${label === undefined ? "" : `${label} `}투표 마감${voted ? ", 투표함" : ""}`
    : label === undefined
      ? undefined
      : `${label}에 ${text}`;
  return (
    <button
      type="button"
      className={["btn small vote", voted && "voted", ended && "ended"]
        .filter(Boolean)
        .join(" ")}
      aria-pressed={voted}
      aria-label={name}
      title={ended ? "투표가 마감됐어요" : hint}
      disabled={ended}
      onClick={() => onVote(!voted)}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M5 12.5l4.5 4.5L19 7.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {text}
    </button>
  );
}
