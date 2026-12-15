import { Fragment, useEffect, useRef, useState } from "react";
import { formatKm, type RouteLegs } from "../geo/distance";
import type { PinRow } from "./pinViews";
import { DROP_ATTRIBUTES, type RouteDropTarget } from "./routeDrag";
import type { GripHandlers, RouteDrag } from "./useRouteDrag";

const LOCATED_TEXT = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
} as const;

/** 끌기 손잡이 아이콘. 점 여섯 개 */
export function GripIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      {[6, 12, 18].map((y) =>
        [9, 15].map((x) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="1.6" fill="currentColor" />
        )),
      )}
    </svg>
  );
}

/**
 * 한 Day의 동선(F-07). 줄 사이에 구간 직선 거리, 맨 아래에 합을 적는다(design-rules.md의 '데스크톱 배치').
 * 편집 권한이면 손잡이를 끌거나 손잡이에서 위·아래 화살표를 눌러 순서를 바꾼다.
 * 끄는 동안은 화면 상태로만 두고, 손을 뗄 때 부르는 쪽이 문서에 한 번 쓴다.
 */
export function DayRoute({
  day,
  rows,
  legs,
  color,
  selectedId,
  canEdit,
  drag,
  grip,
  onStep,
  onSelect,
  onRetry,
}: {
  day: number;
  rows: readonly PinRow[];
  legs: RouteLegs;
  color: string;
  selectedId: string | null;
  canEdit: boolean;
  drag: RouteDrag | null;
  grip: (pinId: string, label: string) => GripHandlers;
  /** 키보드로 한 칸 옮긴다. 옮겼으면 새 자리(0부터)를 돌려준다 */
  onStep: (pinId: string, delta: -1 | 1) => number | null;
  onSelect: (id: string) => void;
  onRetry: (row: PinRow) => void;
}) {
  const [announce, setAnnounce] = useState("");
  const [focusId, setFocusId] = useState<string | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // 키보드로 옮기면 줄이 DOM에서 자리를 바꾸며 포커스를 잃을 수 있다. 옮긴 줄의 손잡이로 돌려놓는다.
  useEffect(() => {
    if (focusId === null) {
      return;
    }
    const handle = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-grip]") ?? []),
    ].find((element) => element.dataset.grip === focusId);
    if (handle && document.activeElement !== handle) {
      handle.focus();
    }
  }, [focusId, rows]);

  const target: RouteDropTarget | null = drag?.target ?? null;
  const dropIndex =
    target?.kind === "list" && target.day === day ? target.index : null;
  const shown = rows.filter((row) => row.id !== drag?.pinId);
  const lineAt = (index: number) =>
    dropIndex === index ? (
      <li className="route-drop-line" aria-hidden="true" />
    ) : null;

  if (rows.length === 0) {
    return (
      <ul
        className="pin-list route-list route-empty"
        aria-label={`Day ${day} 동선`}
        {...{ [DROP_ATTRIBUTES.list]: day }}
      >
        {lineAt(0)}
        <li className="faint">
          아직 이 Day에 넣은 장소가 없어요. 후보를 확정할 때 Day를 고르거나
          Day를 정하지 않은 확정 장소를 이 탭으로 끌어 넣어요.
        </li>
      </ul>
    );
  }

  return (
    <>
      <ul
        ref={listRef}
        className="pin-list route-list"
        aria-label={`Day ${day} 동선`}
        {...{ [DROP_ATTRIBUTES.list]: day }}
      >
        {rows.map((row, index) => {
          const leg = legs.legs[index] ?? null;
          const dragging = drag?.pinId === row.id;
          const shownIndex = shown.indexOf(row);
          return (
            <Fragment key={row.id}>
              {shownIndex >= 0 && lineAt(shownIndex)}
              {leg !== null && (
                <li className="route-gap">직선 {formatKm(leg)}</li>
              )}
              <li
                className={
                  dragging ? "pin-row route-row dragging" : "pin-row route-row"
                }
                {...{ [DROP_ATTRIBUTES.row]: row.id }}
              >
                {canEdit && (
                  <button
                    type="button"
                    className="route-grip"
                    data-grip={row.id}
                    aria-label={`${row.label} 순서 바꾸기`}
                    aria-describedby={`route-grip-help-${day}`}
                    onKeyDown={(event) => {
                      const delta =
                        event.key === "ArrowUp"
                          ? -1
                          : event.key === "ArrowDown"
                            ? 1
                            : null;
                      if (delta === null) {
                        return;
                      }
                      event.preventDefault();
                      const moved = onStep(row.id, delta);
                      if (moved !== null) {
                        setFocusId(row.id);
                        setAnnounce(
                          `${row.label}: ${moved + 1}번째로 옮겼어요.`,
                        );
                      }
                    }}
                    {...grip(row.id, row.label)}
                  >
                    <GripIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="pin-row-main"
                  aria-current={row.id === selectedId ? "true" : undefined}
                  onClick={() => onSelect(row.id)}
                >
                  <span
                    className="pin-row-icon pin-row-number"
                    style={{ background: color }}
                  >
                    {index + 1}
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
            </Fragment>
          );
        })}
        {lineAt(shown.length)}
      </ul>
      <p className="route-total sub">
        {[
          legs.legs.some((leg) => leg !== null) &&
            `직선 거리 합 ${formatKm(legs.total)}`,
          canEdit && rows.length > 1 && "끌어서 순서를 바꿔요",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {canEdit && (
        <p id={`route-grip-help-${day}`} className="visually-hidden">
          위아래 화살표로 순서를 바꿔요.
        </p>
      )}
      <p className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
    </>
  );
}
