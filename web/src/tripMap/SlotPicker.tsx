import "./slots.css";

/** 장소 카드에서 이 장소를 어느 자리의 후보로 둘지 고른다(결정 0062) */
export function SlotPicker({
  slots,
  onPick,
}: {
  slots: readonly {
    id: string;
    title: string;
    /** "Day 1 · 2번째" */
    where: string;
    picked: boolean;
  }[];
  onPick: (slotId: string, on: boolean) => void;
}) {
  return (
    <div className="pin-section" role="group" aria-label="후보로 넣을 자리">
      <span className="field-label">어느 자리의 후보인가요?</span>
      <div className="category-picks">
        {slots.map((slot) => (
          <button
            key={slot.id}
            type="button"
            className="category-pick slot-pick"
            aria-pressed={slot.picked}
            onClick={() => onPick(slot.id, !slot.picked)}
          >
            <span className="slot-option-name">{slot.title}</span>
            <span className="faint">{slot.where}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
