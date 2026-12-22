import { useEffect, useId, useRef, useState } from "react";
import { formatMinutes, parseStay } from "../trip/schedule";
import {
  manualLegText,
  MANUAL_MODES,
  TRAVEL_MODE_LABELS,
  type ManualLegTime,
  type ManualMode,
} from "../trip/travelTime";

/**
 * 사람이 적는 구간 이동 시간(결정 0104). 동선의 구간 줄과 오늘 모드의 다음 장소에 둔다.
 * 적은 값은 문서에 있어 모두에게 같다. 고치는 동안에는 내 초안을 보여 주고, `저장`을 누를 때 한 번 쓴다.
 * 수단과 시간은 한 값이라 함께 쓴다.
 */
export function LegTimeEdit({
  label,
  value,
  onCommit,
}: {
  /** 가는 곳의 이름. 줄마다 같은 단추라서 이름을 붙여 읽는다 */
  label: string;
  value: ManualLegTime | null;
  /** 보기 권한이면 null이다. 적은 값을 보여 주기만 한다 */
  onCommit: ((value: ManualLegTime | null) => void) | null;
}) {
  const [editing, setEditing] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  /** 닫은 뒤 여는 단추로 초점을 돌려줄지. 편집 칸 안에 초점이 있을 때만 돌려준다 */
  const refocus = useRef(false);
  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      opener.current?.focus();
    }
  }, [editing]);

  const close = (focusBack: boolean) => {
    refocus.current = focusBack;
    setEditing(false);
  };

  const text = value && (
    <strong className="travel-manual">
      {manualLegText(value)}
      <span className="visually-hidden"> (적은 시간)</span>
    </strong>
  );
  if (onCommit === null) {
    return text;
  }
  return (
    <>
      {text}
      {text && " "}
      {editing ? (
        !value && <span>이동 시간 적기</span>
      ) : (
        <button
          ref={opener}
          type="button"
          className="travel-leg-button"
          aria-label={`${label}까지 이동 시간 ${value ? "고치기" : "적기"}`}
          onClick={() => setEditing(true)}
        >
          {value ? "고치기" : "시간 적기"}
        </button>
      )}
      {editing && (
        <LegTimeForm
          label={label}
          value={value}
          onCommit={(next, focusBack) => {
            if (next !== undefined) {
              onCommit(next);
            }
            close(focusBack);
          }}
        />
      )}
    </>
  );
}

/** 고치는 칸. `undefined`는 쓰지 않고 닫는 것이다 */
function LegTimeForm({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: ManualLegTime | null;
  onCommit: (
    value: ManualLegTime | null | undefined,
    focusBack: boolean,
  ) => void;
}) {
  const errorId = useId();
  /** 칸을 연 때의 값. 고치는 사이 남이 바꿔도 이것과 견준다 */
  const [opened] = useState(value);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ManualMode | null>(value?.mode ?? null);
  const [draft, setDraft] = useState(
    value === null ? "" : formatMinutes(value.minutes),
  );
  const [invalid, setInvalid] = useState(false);
  /** 한글을 조합하는 중에 Enter를 눌렀다. 조합이 끝난 글로 쓴다 */
  const enterWhileComposing = useRef(false);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const inside = () => box.current?.contains(document.activeElement) ?? false;
  const save = (text: string) => {
    const minutes = parseStay(text);
    if (minutes === undefined) {
      setInvalid(true);
      return;
    }
    // 비우고 저장하면 지운다. 연 때와 같은 값이면 쓰지 않고 닫는다.
    // 연 뒤에 남이 같은 구간을 고쳤어도, 내가 바꾸지 않은 값으로 덮거나 지우지 않는다.
    const next = minutes === null ? null : { minutes, mode };
    onCommit(sameLegTime(next, opened) ? undefined : next, inside());
  };

  return (
    <div
      ref={box}
      className="leg-editor"
      role="group"
      aria-label={`${label}까지 이동 시간`}
    >
      <div className="segment" role="group" aria-label="이동 수단">
        {MANUAL_MODES.map((pick) => (
          <button
            key={pick}
            type="button"
            aria-pressed={mode === pick}
            onClick={() => setMode(mode === pick ? null : pick)}
          >
            {TRAVEL_MODE_LABELS[pick]}
          </button>
        ))}
      </div>
      <div className="leg-editor-row">
        <input
          ref={input}
          className="input"
          aria-label="걸리는 시간"
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          value={draft}
          placeholder="예: 20분"
          maxLength={20}
          onChange={(e) => {
            setInvalid(false);
            setDraft(e.target.value);
          }}
          onCompositionEnd={(e) => {
            if (enterWhileComposing.current) {
              enterWhileComposing.current = false;
              save(e.currentTarget.value);
            }
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) {
              enterWhileComposing.current = e.code === "Enter";
            } else if (e.key === "Enter") {
              e.preventDefault();
              save(draft);
            } else if (e.key === "Escape") {
              // 패널이나 카드까지 닫지 않는다.
              e.stopPropagation();
              onCommit(undefined, true);
            }
          }}
        />
        <button
          type="button"
          className="btn small primary"
          aria-label={`${label}까지 이동 시간 저장`}
          onClick={() => save(draft)}
        >
          저장
        </button>
        {value && (
          <button
            type="button"
            className="btn small"
            aria-label={`${label}까지 이동 시간 지우기`}
            onClick={() => onCommit(null, inside())}
          >
            지우기
          </button>
        )}
        <button
          type="button"
          className="btn small"
          aria-label={`${label}까지 이동 시간 닫기`}
          onClick={() => onCommit(undefined, inside())}
        >
          닫기
        </button>
      </div>
      {invalid && (
        <span id={errorId} className="field-error" role="alert">
          24시간까지 적을 수 있어요. 예: 20분, 1시간 10분
        </span>
      )}
    </div>
  );
}

function sameLegTime(
  a: ManualLegTime | null,
  b: ManualLegTime | null,
): boolean {
  return a === null || b === null
    ? a === b
    : a.minutes === b.minutes && a.mode === b.mode;
}
