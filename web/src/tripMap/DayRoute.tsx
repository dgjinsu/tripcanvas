import {
  Fragment,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatKm } from "../geo/distance";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { CommentCountText } from "./CommentCountText";
import type { RouteTravel } from "./DayTravel";
import { LinkedRow } from "./LinkedRow";
import { LOCATED_TEXT, type PinRow } from "./pinViews";
import { StopNumber } from "./StopNumber";
import type { ScheduleTexts, StopClock } from "./scheduleViews";
import { StopHours } from "./StopHours";
import { StopTime } from "./StopTime";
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

/** 구간 거리. `legs`는 줄마다 앞에서 온 거리, `end`는 마지막 장소에서 끝 숙소까지다 */
export interface DayRouteLegs {
  legs: (number | null)[];
  end?: number | null;
  total: number;
}

/** 줄 끝의 구간 거리. 모든 Day를 이어 볼 때 줄 사이를 벌리지 않게 여기에 적는다(결정 0070) */
function RowLeg({ meters }: { meters: number | null }) {
  return (
    meters !== null && (
      <span className="route-leg" title="앞 장소에서 직선 거리">
        <span className="visually-hidden">앞 장소에서 직선 </span>
        {formatKm(meters)}
      </span>
    )
  );
}

/**
 * 줄 사이의 구간 한 줄. 직선 거리 뒤에 이동 시간과 적기 단추를 ` · `로 잇는다(결정 0050, 0104).
 * 위치를 모르는 핀 앞뒤도 사람이 적을 구간이라 거리 없이 줄이 생길 수 있다. 적을 것이 없으면 그리지 않는다.
 */
function GapRow({
  meters,
  parts = [],
}: {
  meters: number | null;
  parts?: readonly ReactNode[];
}) {
  const all = [
    meters !== null && <span key="km">직선 {formatKm(meters)}</span>,
    ...parts,
  ].filter((part) => part !== false);
  return (
    all.length > 0 && (
      <li className="route-gap">
        {all.map((part, index) => (
          // 앞에 글이 끼어도 고치던 칸이 새로 만들어지지 않게 조각의 열쇠를 그대로 쓴다.
          <Fragment
            key={isValidElement(part) && part.key !== null ? part.key : index}
          >
            {index > 0 && " · "}
            {part}
          </Fragment>
        ))}
      </li>
    )
  );
}

/** 이름 아래의 종류와 메모. 정할 것이 남은 자리는 `row.slot`의 글이 대신한다 */
function rowNote({ category, memo, slot }: PinRow): string {
  return [
    category !== "other" && slot?.open !== true && CATEGORY_LABELS[category],
    memo,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 시작이나 끝 숙소 한 줄(F-13). 끌 수 없고 놓을 자리도 아니다. 숙소는 `lodging`으로만 바뀐다 */
function LodgingStop({
  row,
  note,
  clock,
  timed,
  leg = null,
  selectedId,
  onSelect,
}: {
  row: PinRow;
  note: string;
  /** 줄 끝에 적을 거리(m) */
  leg?: number | null;
  clock: StopClock | null;
  /** 시각 칸을 두는 목록인지 */
  timed: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <LinkedRow pinId={row.id} className="pin-row route-lodging">
      {timed && <StopTime clock={clock} label={row.label} />}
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
          {clock && <span className="visually-hidden">{clock.full}</span>}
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
        <RowLeg meters={leg} />
      </button>
    </LinkedRow>
  );
}

/**
 * 한 Day의 동선(F-07). 줄 사이에 구간 직선 거리, 맨 아래에 합을 적는다(design-rules.md의 '데스크톱 배치').
 * 숙소가 정해진 밤이면 맨 앞에 전날 밤 숙소, 맨 뒤에 그날 밤 숙소를 둔다(F-13). 거리도 숙소까지 센다.
 * `travel`이 있으면 거리 뒤에 이동 시간과 사람이 적은 시간을 붙인다(결정 0050, 0104).
 * `times`가 있으면 줄 맨 앞에 시각을, 이름 아래에 머무는 시간을 적는다(결정 0058, 0063).
 * `onTime`이 있으면 시각 칸이 방문 시각과 머무는 시간을 적으러 가는 단추다(결정 0061).
 * `compact`면 구간 거리를 줄 끝에 적고 이름 아래에 종류와 메모를 둔다. 하루 합은 부르는 쪽이 적는다.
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
  compact = false,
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
  compact?: boolean;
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
  // 잃었을 때만 돌려놓는다. 그 뒤 줄 사이의 구간 시간 칸(결정 0104)에서 쓰는 중이면 뺏지 않는다.
  useEffect(() => {
    if (focusId === null) {
      return;
    }
    const active = document.activeElement;
    if (active !== null && active !== document.body) {
      return;
    }
    const handle = [
      ...(listRef.current?.querySelectorAll<HTMLElement>("[data-grip]") ?? []),
    ].find((element) => element.dataset.grip === focusId);
    handle?.focus();
  }, [focusId, rows]);

  const target: RouteDropTarget | null = drag?.target ?? null;
  const dropIndex =
    target?.kind === "list" && target.day === day ? target.index : null;
  const shown = rows.filter((row) => row.id !== drag?.pinId);
  const lineAt = (index: number) =>
    dropIndex === index ? (
      <li className="route-drop-line" aria-hidden="true" />
    ) : null;

  // 적을 시각도 적으러 갈 단추도 없으면 빈 칸을 두지 않는다.
  const timed =
    times !== null &&
    (times.clocked || (onTime !== undefined && rows.length > 0));
  const startRow = start && (
    <LodgingStop
      row={start}
      note={
        end?.id === start.id && rows.length === 0 ? "숙소" : "숙소에서 출발"
      }
      clock={times?.leaveClock ?? null}
      timed={timed}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
  const endRow = end && !(rows.length === 0 && end.id === start?.id) && (
    <LodgingStop
      row={end}
      note="숙소에서 묵어요"
      clock={times?.lodgingClock ?? null}
      timed={timed}
      leg={compact ? (legs.end ?? null) : null}
      selectedId={selectedId}
      onSelect={onSelect}
    />
  );
  const endLeg = compact ? null : (legs.end ?? null);
  const endGap = !compact && end && (
    <GapRow meters={endLeg} parts={travel?.gap("end", end.label)} />
  );

  if (rows.length === 0) {
    return (
      <ul
        className="pin-list route-list route-empty"
        aria-label={`Day ${day} 동선`}
        {...{ [DROP_ATTRIBUTES.list]: day }}
      >
        {startRow}
        {lineAt(0)}
        <li className={compact ? "visually-hidden" : "faint"}>
          {canEdit && !compact
            ? `아직 넣은 장소가 없어요. 장소를 찾아 Day ${day}에 바로 넣거나, 후보를 확정해 넣어요.`
            : "아직 넣은 장소가 없어요."}
        </li>
        {endGap}
        {endRow}
      </ul>
    );
  }

  return (
    <>
      <ul
        ref={listRef}
        className={[
          "pin-list route-list",
          timed && "route-timed",
          compact && "route-compact",
          canEdit && "route-sortable",
        ]
          .filter(Boolean)
          .join(" ")}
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
              {!compact && (
                <GapRow meters={leg} parts={travel?.gap(index, row.label)} />
              )}
              <LinkedRow
                pinId={row.id}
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
                    title="끌어서 순서 바꾸기"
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
                {timed && (
                  <StopTime
                    clock={times.clocks[index] ?? null}
                    label={row.label}
                    onEdit={onTime && (() => onTime(row.id))}
                  />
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
                    {times?.clocks[index] && (
                      <span className="visually-hidden">
                        {times.clocks[index].full}
                      </span>
                    )}
                    {row.slot && <span className="faint">{row.slot.note}</span>}
                    {compact && rowNote(row) !== "" && (
                      <span className="faint route-note">{rowNote(row)}</span>
                    )}
                    {!compact && times?.stays[index] && (
                      <span className="faint">{times.stays[index]}</span>
                    )}
                    {times?.late[index] && (
                      <span className="schedule-late">{times.late[index]}</span>
                    )}
                    {row.osm !== undefined && (
                      <StopHours
                        osm={row.osm}
                        day={day}
                        visit={times?.visits[index] ?? null}
                      />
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
                  {compact && <RowLeg meters={leg} />}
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
              </LinkedRow>
            </Fragment>
          );
        })}
        {lineAt(shown.length)}
        {endGap}
        {endRow}
      </ul>
      {!compact && (
        <p className="route-total sub">
          {[
            (endLeg !== null || legs.legs.some((leg) => leg !== null)) &&
              `직선 거리 합 ${formatKm(legs.total)}`,
            travel?.total,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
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
