import { formatDate, type TripDay } from "../trip/days";

/** Day 고르기. current가 undefined면 아무것도 누르지 않은 상태다. null은 나중에 정하기다 */
export function DayPicks({
  days,
  current,
  onPick,
}: {
  days: readonly TripDay[];
  current: number | null | undefined;
  onPick: (day: number | null) => void;
}) {
  return (
    <div className="category-picks">
      {days.map((d) => (
        <button
          key={d.number}
          type="button"
          className="category-pick"
          aria-pressed={current === d.number}
          onClick={() => onPick(d.number)}
        >
          Day {d.number} · {formatDate(d.date)}
        </button>
      ))}
      <button
        type="button"
        className="category-pick"
        aria-pressed={current === null}
        onClick={() => onPick(null)}
      >
        나중에 정하기
      </button>
    </div>
  );
}
