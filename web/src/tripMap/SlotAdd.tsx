import { useState } from "react";
import { PIN_TEXT_MAX } from "../collab/pins";
import { useFocusHandoff } from "../components/useFocusHandoff";
import "./slots.css";

/** Day 동선 아래에서 투표로 정할 자리를 넣는다(결정 0062). 넣으면 부르는 쪽이 자리 카드를 연다 */
export function SlotAdd({
  day,
  onAdd,
}: {
  day: number;
  onAdd: (title: string) => void;
}) {
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [title, setTitle] = useState<string | null>(null);
  const close = () => {
    handoff();
    setTitle(null);
  };
  return (
    <div ref={box} className="slot-add">
      {title === null ? (
        <button
          type="button"
          className="btn small"
          data-focus-next
          onClick={() => {
            handoff();
            setTitle("");
          }}
        >
          + 투표로 정할 자리
        </button>
      ) : (
        <form
          aria-label={`Day ${day}에 정할 자리 넣기`}
          onSubmit={(event) => {
            event.preventDefault();
            const text = title.trim();
            if (text !== "") {
              setTitle(null);
              onAdd(text);
            }
          }}
        >
          <input
            className="input"
            value={title}
            maxLength={PIN_TEXT_MAX}
            aria-label="정할 자리 이름"
            placeholder="예: 점심 밥집"
            data-focus-next
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.stopPropagation();
                close();
              }
            }}
          />
          <button
            type="submit"
            className="btn small primary"
            disabled={title.trim() === ""}
          >
            넣기
          </button>
          <button type="button" className="btn small" onClick={close}>
            취소
          </button>
        </form>
      )}
    </div>
  );
}
