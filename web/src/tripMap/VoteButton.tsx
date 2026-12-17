/** 투표 단추. 체크 아이콘에 `투표`, 내가 투표했으면 채운 `투표함`이다(design-rules.md의 '화면 글과 범위') */
export function VoteButton({
  voted,
  label,
  hint,
  onVote,
}: {
  voted: boolean;
  /** 목록처럼 장소가 여럿인 자리에서 단추 이름에 넣을 장소 이름 */
  label?: string;
  /** 단축키를 알리는 툴팁 */
  hint?: string | undefined;
  onVote: (on: boolean) => void;
}) {
  const text = voted ? "투표함" : "투표";
  return (
    <button
      type="button"
      className={voted ? "btn small vote voted" : "btn small vote"}
      aria-pressed={voted}
      aria-label={label === undefined ? undefined : `${label}에 ${text}`}
      title={hint}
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
