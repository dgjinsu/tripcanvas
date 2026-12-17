import { Fragment, useEffect, useRef, useState } from "react";
import { formatKm } from "../geo/distance";
import { CategoryIcon } from "../map/CategoryIcon";
import { CommentCountText } from "./CommentCountText";
import type { RouteTravel } from "./DayTravel";
import { LOCATED_TEXT, type PinRow } from "./pinViews";
import { StopNumber } from "./StopNumber";
import type { ScheduleTexts } from "./scheduleViews";
import { DROP_ATTRIBUTES, type RouteDropTarget } from "./routeDrag";
import type { GripHandlers, RouteDrag } from "./useRouteDrag";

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

function ClockIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

/** 구간 거리. `legs`는 줄마다 앞에서 온 거리, `end`는 마지막 장소에서 끝 숙소까지다 */
export interface DayRouteLegs {
  legs: (number | null)[];
  end?: number | null;
  total: number;
}

/** 숙소 줄의 안내 뒤에 시각을 붙인다 */
const withTime = (note: string, time: string | null | undefined) =>
  time ? `${note} · ${time}` : note;

/** 시작이나 끝 숙소 한 줄(F-13). 끌 수 없고 놓을 자리도 아니다. 숙소는 `lodging`으로만 바뀐다 */
function LodgingStop({
  row,
  note,
  selectedId,
  onSelect,
}: {
  row: PinRow;
  note: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <li className="pin-row route-lodging">
      <button
        type="button"
        className="pin-row-main"
        aria-current={row.id === selectedId ? "true" : undefined}
        onClick={() => onSelect(row.id)}
      >
        <span className="pin-row-icon pin-row-stay">
          <CategoryIcon category="lodging" />
        </span>
        <span className="pin-row-text">
          <strong>{row.label}</strong>
          <span className="faint">
            {note}
            {row.located !== "ok" && ` · ${LOCATED_TEXT[row.located]}`}
            {row.comments.count > 0 && (
              <>
                {" · "}
                <CommentCountText comments={row.comments} />
              </>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

/**
 * 한 Day의 동선(F-07). 줄 사이에 구간 직선 거리, 맨 아래에 합을 적는다(design-rules.md의 '데스크톱 배치').
 * 숙소가 정해진 밤이면 맨 앞에 전날 밤 숙소, 맨 뒤에 그날 밤 숙소를 둔다(F-13). 거리도 숙소까지 센다.
 * `travel`이 있으면 거리 뒤에 이동 시간을 붙인다(결정 0050).
 * `times`가 있으면 줄마다 도착과 출발 시각을 적는다(결정 0058).
 * `onTime`이 있으면 줄 끝에 방문 시각과 머무는 시간을 적으러 가는 단추를 둔다(결정 0061).
 * 편집 권한이면 손잡이를 끌거나 손잡이에서 위·아래 화살표를 눌러 순서를 바꾼다.
 * 끄는 동안은 화면 상태로만 두고, 손을 뗄 때 부르는 쪽이 문서에 한 번 쓴다.
 */
export function DayRoute({
  day,
  rows,
  start = null,
  end = null,
  legs,
  travel = null,
  times = null,
  color,
  selectedId,
  canEdit,
  drag,
  grip,
  onStep,
  onSelect,
  onTime,
  onRetry,
}: {
  day: number;
  rows: readonly PinRow[];
  /** 전날 밤 숙소. Day 1이나 정하지 않았으면 null이다 */
  start?: PinRow | null;
  /** 그날 밤 숙소. 마지막 Day나 정하지 않았으면 null이다 */
  end?: PinRow | null;
  legs: DayRouteLegs;
  travel?: RouteTravel | null;
  times?: ScheduleTexts | null;
  color: string;
  selectedId: string | null;
  canEdit: boolean;
  drag: RouteDrag | null;
  grip: (pinId: string, label: string) => GripHandlers;
  /** 키보드로 한 칸 옮긴다. 옮겼으면 새 자리(0부터)를 돌려준다 */
  onStep: (pinId: string, delta: -1 | 1) => number | null;
  onSelect: (id: string) => void;
  onTime?: ((id: string) => void) | undefined;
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

  const startRow = start && (
    <LodgingStop
      row={start}
      note={
        end?.id === start.id && rows.length === 0
          ? "숙소"
          : withTime("숙소에서 출발", times?.leave)
      }
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
  const endRow = end && !(rows.length === 0 && end.id === start?.id) && (
    <LodgingStop
      row={end}
      note={withTime("숙소에서 묵어요", times?.lodging)}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
  const endLeg = legs.end ?? null;

  if (rows.length === 0) {
    return (
      <ul
        className="pin-list route-list route-empty"
        aria-label={`Day ${day} 동선`}
        {...{ [DROP_ATTRIBUTES.list]: day }}
      >
        {startRow}
        {lineAt(0)}
        <li className="faint">
          아직 이 Day에 넣은 장소가 없어요. 후보를 확정할 때 Day를 고르거나
          Day를 정하지 않은 확정 장소를 이 탭으로 끌어 넣어요.
        </li>
        {endLeg !== null && (
          <li className="route-gap">
            직선 {formatKm(endLeg)}
            {end && travel?.gap("end", end.label)}
          </li>
        )}
        {endRow}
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
        {startRow}
        {rows.map((row, index) => {
          const leg = legs.legs[index] ?? null;
          const dragging = drag?.pinId === row.id;
          const shownIndex = shown.indexOf(row);
          return (
            <Fragment key={row.id}>
              {shownIndex >= 0 && lineAt(shownIndex)}
              {leg !== null && (
                <li className="route-gap">
                  직선 {formatKm(leg)}
                  {travel?.gap(index, row.label)}
                </li>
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
                  <StopNumber
                    number={index + 1}
                    color={color}
                    open={row.slot?.open ?? false}
                  />
                  <span className="pin-row-text">
                    <strong>{row.label}</strong>
                    {row.slot && <span className="faint">{row.slot.note}</span>}
                    {times?.stops[index] && (
                      <span className="sub">{times.stops[index]}</span>
                    )}
                    {times?.late[index] && (
                      <span className="schedule-late">{times.late[index]}</span>
                    )}
                    {row.located !== "ok" && (
                      <span className="faint">{LOCATED_TEXT[row.located]}</span>
                    )}
                    {row.comments.count > 0 && (
                      <span className="faint">
                        <CommentCountText comments={row.comments} />
                      </span>
                    )}
                  </span>
                </button>
                {row.located === "error" && (
                  <button
                    type="button"
                    className="btn small"
                    aria-label={`${row.label} 다시 찾기`}
                    onClick={() => onRetry(row)}
                  >
                    다시 찾기
                  </button>
                )}
                {onTime && (
                  <button
                    type="button"
                    className="route-time"
                    aria-label={`${row.label} 시간 적기`}
                    title="시간 적기"
                    onClick={() => onTime(row.id)}
                  >
                    <ClockIcon />
                  </button>
                )}
              </li>
            </Fragment>
          );
        })}
        {lineAt(shown.length)}
        {endLeg !== null && (
          <li className="route-gap">
            직선 {formatKm(endLeg)}
            {end && travel?.gap("end", end.label)}
          </li>
        )}
        {endRow}
      </ul>
      <p className="route-total sub">
        {[
          (endLeg !== null || legs.legs.some((leg) => leg !== null)) &&
            `직선 거리 합 ${formatKm(legs.total)}`,
          travel?.total,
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
