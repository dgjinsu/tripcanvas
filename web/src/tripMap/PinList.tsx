import { CategoryIcon } from "../map/CategoryIcon";
import type { PinRow } from "./pinViews";

const LOCATED_TEXT = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
} as const;

/**
 * 후보 목록. 지도에 그릴 수 없는 핀도 여기에는 나온다. 눌러서 고치거나 지울 수 있다(결정 0017).
 * 표와 확정은 M4에서 더한다.
 */
export function PinList({
  rows,
  selectedId,
  onSelect,
  onRetry,
}: {
  rows: readonly PinRow[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRetry: (row: PinRow) => void;
}) {
  if (rows.length === 0) {
    return (
      <p className="faint">
        아직 넣은 장소가 없어요. 장소를 찾거나 지도를 우클릭하거나 길게 눌러
        넣어 보세요.
      </p>
    );
  }
  return (
    <ul className="pin-list" aria-label="후보 목록">
      {rows.map((row) => (
        <li key={row.id} className="pin-row">
          <button
            type="button"
            className="pin-row-main"
            aria-current={row.id === selectedId ? "true" : undefined}
            onClick={() => onSelect(row.id)}
          >
            <span className="pin-row-icon">
              <CategoryIcon category={row.category} />
            </span>
            <span className="pin-row-text">
              <strong>{row.label}</strong>
              {row.located !== "ok" && (
                <span className="faint">{LOCATED_TEXT[row.located]}</span>
              )}
            </span>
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
        </li>
      ))}
    </ul>
  );
}
