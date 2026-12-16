import { useId, useRef, useState } from "react";
import { formatMinutes, parseStay } from "../trip/schedule";
import "./schedule.css";

/** 자주 쓰는 머무는 시간(분) */
const PICKS = [30, 60, 90, 120, 180];

/** 핀 카드의 머무는 시간(결정 0058). 다른 시간은 칸에 적는다.
 * 단추를 다시 눌러 지우지 않는다. 남이 방금 같은 값을 적었으면 그 값을 지우게 되기 때문이다 */
export function StaySection({
  minutes,
  canEdit,
  onCommit,
}: {
  minutes: number | null;
  canEdit: boolean;
  onCommit: (minutes: number | null) => void;
}) {
  if (!canEdit) {
    return minutes === null ? null : (
      <div className="pin-section">
        <span className="field-label">머무는 시간</span>
        <span>{formatMinutes(minutes)}</span>
      </div>
    );
  }
  return (
    <div className="pin-section" role="group" aria-label="머무는 시간">
      <span className="field-label" aria-hidden="true">
        머무는 시간
      </span>
      <div className="category-picks">
        {PICKS.map((pick) => (
          <button
            key={pick}
            type="button"
            className="category-pick"
            aria-pressed={minutes === pick}
            onClick={() => onCommit(pick)}
          >
            {formatMinutes(pick)}
          </button>
        ))}
        {minutes !== null && (
          <button
            type="button"
            className="category-pick"
            aria-label="머무는 시간 지우기"
            onClick={() => onCommit(null)}
          >
            지우기
          </button>
        )}
      </div>
      <StayField minutes={minutes} onCommit={onCommit} />
    </div>
  );
}

/** 직접 적는 칸. 쓰는 때와 초안 규칙은 숙소 비교의 1박 가격 칸과 같다 */
function StayField({
  minutes,
  onCommit,
}: {
  minutes: number | null;
  onCommit: (minutes: number | null) => void;
}) {
  const errorId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  /** 한글을 조합하는 중에 Enter를 눌렀다. 조합이 끝난 글로 쓴다 */
  const enterWhileComposing = useRef(false);
  const commit = (text: string | null) => {
    if (text === null) {
      return;
    }
    const parsed = parseStay(text);
    if (parsed === undefined) {
      setInvalid(true);
    } else if (parsed !== minutes) {
      onCommit(parsed);
    }
    setDraft(null);
  };
  return (
    <>
      <input
        className="input"
        aria-label="머무는 시간 직접 적기"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        value={draft ?? (minutes === null ? "" : formatMinutes(minutes))}
        placeholder="직접 적기. 예: 1시간 20분"
        maxLength={20}
        onChange={(e) => {
          setInvalid(false);
          setDraft(e.target.value);
        }}
        onBlur={() => commit(draft)}
        onCompositionEnd={(e) => {
          if (enterWhileComposing.current) {
            enterWhileComposing.current = false;
            commit(e.currentTarget.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) {
            enterWhileComposing.current = e.code === "Enter";
          } else if (e.key === "Enter") {
            commit(draft);
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
      />
      {invalid && (
        <span id={errorId} className="field-error" role="alert">
          24시간까지 적을 수 있어요. 예: 90분, 1시간 20분
        </span>
      )}
    </>
  );
}
