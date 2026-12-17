import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { formatClock, parseClock, type ScheduleInput } from "../trip/schedule";
import type { LegTime, TravelLeg } from "../trip/travelTime";
import { scheduleTexts, type ScheduleTexts } from "./scheduleViews";
import "./schedule.css";

/** 손가락으로 고른 뒤 이만큼 더 고치지 않으면 문서에 쓴다. 휴대폰의 시각 고르기는 닫아도 칸에 머물러서 blur가 오지 않는다 */
const COMMIT_MS = 1000;

/** 손가락으로 쓰는 기기인지. 키보드로 시와 분을 나눠 치는 기기에서는 사이에 쓰면 중간 값이 저장된다 */
const isTouch = () =>
  typeof window.matchMedia === "function" &&
  window.matchMedia("(pointer: coarse)").matches;

/**
 * 한 Day의 시간표(결정 0058). 동선 위에 시작 시각을, 아래에 하루 요약을 그리고 줄마다의 글을 `children`에 넘긴다.
 * 이동 시간은 이미 받은 값만 쓴다. 시각은 저장하지 않는다.
 */
export function DaySchedule({
  input,
  timeOf,
  canEdit,
  onStart,
  children,
}: {
  input: ScheduleInput;
  timeOf: (leg: TravelLeg) => LegTime;
  canEdit: boolean;
  onStart: (minutes: number | null) => void;
  children: (texts: ScheduleTexts) => ReactNode;
}) {
  const texts = scheduleTexts(input, timeOf);
  const { start, stays, fromLodging, toLodging } = input;
  // 갈 곳이 없는 날에는 칸을 두지 않는다. 이미 적은 시각은 지울 수 있게 보여 준다.
  const planned = stays.length > 0 || (fromLodging && toLodging);
  return (
    <>
      {canEdit && (planned || start !== null) && (
        <StartField
          start={start}
          note={
            start === null
              ? "적으면 도착 시각이 나와요"
              : fromLodging
                ? "숙소에서 나가는 시각"
                : "첫 장소에 도착하는 시각"
          }
          onCommit={onStart}
        />
      )}
      {!canEdit && start !== null && planned && (
        <p className="schedule-start">
          <span className="field-label">시작 시각</span>
          <strong>{formatClock(start)}</strong>
        </p>
      )}
      {children(texts)}
      {(texts.day || texts.long) && (
        <div className="schedule-day">
          {texts.day && <strong>{texts.day}</strong>}
          {texts.missing && <span className="sub">{texts.missing}</span>}
          {texts.long && <span className="schedule-long">{texts.long}</span>}
        </div>
      )}
    </>
  );
}

/**
 * 시작 시각 칸. Enter를 누르거나 칸을 벗어나면 한 번 쓴다. 손가락으로 고르는 기기는 고르기를 멈춰도 쓴다.
 * 고치는 동안에는 내 초안을 보여 준다. 쓰고 나면 초안을 버려서 남이 그 뒤에 고친 값을 덮지 않는다.
 */
function StartField({
  start,
  note,
  onCommit,
}: {
  start: number | null;
  note: string;
  onCommit: (minutes: number | null) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);

  /** 쓸 수 있는 초안이면 쓰고 버린다. 시나 분만 채웠으면 false다 */
  const commit = (): boolean => {
    if (draft === null) {
      return true;
    }
    // 한쪽만 채운 칸도 값은 빈 글이다. 지운 것과 가른다.
    if (draft === "" && input.current?.validity.badInput) {
      return false;
    }
    const minutes = parseClock(draft);
    setDraft(null);
    if (minutes !== start) {
      onCommit(minutes);
    }
    return true;
  };
  // 타이머가 늘 마지막 초안으로 쓰게 한다.
  const latest = useRef(commit);
  useEffect(() => {
    latest.current = commit;
  });
  useEffect(() => {
    if (draft === null || !isTouch()) {
      return;
    }
    const timer = setTimeout(() => latest.current(), COMMIT_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  return (
    <div className="schedule-start">
      <label htmlFor={id} className="field-label">
        시작 시각
      </label>
      <input
        ref={input}
        id={id}
        type="time"
        className="input schedule-time"
        aria-describedby={`${id}-note`}
        value={draft ?? (start === null ? "" : formatClock(start))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (!commit()) {
            setDraft(null);
          }
        }}
        onKeyUp={(e) => {
          // 빈 칸에 시만 치면 값이 그대로 빈 글이라 change가 오지 않는다.
          // 초안을 시작해 두어야 그사이 남이 적은 시각이 내가 치는 칸에 섞이지 않는다.
          if (draft === null && e.currentTarget.validity.badInput) {
            setDraft("");
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
          } else if (e.key === "Escape" && draft !== null) {
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
      <span id={`${id}-note`} className="faint">
        {note}
      </span>
    </div>
  );
}
