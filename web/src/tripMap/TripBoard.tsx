import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { Participant } from "../api/endpoints";
import type { Lodging, LodgingState } from "../collab/lodging";
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import type { Voter } from "../collab/votes";
import { formatKm } from "../geo/distance";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { dayColor } from "../trip/dayColors";
import { formatDate, type TripDay } from "../trip/days";
import {
  boardDrop,
  dropEffect,
  dropHint,
  dropMessage,
  sideStep,
  type BoardDrop,
} from "./boardViews";
import { CommentCountText } from "./CommentCountText";
import type { CommentCount } from "./commentsSeen";
import { GripIcon } from "./DayRoute";
import {
  buildRowsFor,
  LOCATED_TEXT,
  type PinRow,
  type PlaceLookup,
} from "./pinViews";
import {
  DROP_ATTRIBUTES,
  stepNeighbors,
  type Neighbors,
  type RouteDropTarget,
} from "./routeDrag";
import { dayPlan, planLegs } from "./routeViews";
import { boardDayTexts, visitTimes } from "./scheduleViews";
import { SCROLL_COLUMN, useEdgeScroll } from "./useEdgeScroll";
import { CARD_MAIN, useRouteDrag } from "./useRouteDrag";
import { StopNumber } from "./StopNumber";
import { VoterAvatars } from "./VoterAvatars";
import "./board.css";

/**
 * 보드 보기(F-07, 시안 W41-Board). 후보와 Day마다 칸을 나란히 두고, 카드를 끌어 Day와 순서를 정한다.
 * 후보를 Day 칸에 놓으면 확정한다. Day의 장소를 후보 칸에 놓으면 Day만 빠진다(결정 0038).
 * 숙소 카드는 `lodging`에서 계산해 그린다. 끌 수 없다.
 *
 * 끄는 동안은 이 화면의 상태로만 두고, 놓을 때 `onMove`, `onConfirm`, `onClearDay` 가운데 하나를 한 번 부른다.
 */
export function TripBoard({
  header,
  days,
  candidates,
  unscheduled,
  route,
  lodging,
  lodgingStates,
  dayStarts,
  pins,
  places,
  votes,
  comments,
  participants,
  selections,
  selectedId,
  canEdit,
  onMove,
  onConfirm,
  onClearDay,
  onSelect,
  onRetry,
}: {
  /** 왼쪽 위의 여행 제목과 연결 상태 */
  header: ReactNode;
  days: readonly TripDay[];
  /** buildCandidateRows의 결과. 득표순이다 */
  candidates: readonly PinRow[];
  /** Day가 없는 확정 핀 */
  unscheduled: readonly PinRow[];
  route: Route;
  lodging: Lodging;
  lodgingStates: ReadonlyMap<string, LodgingState>;
  /** Day마다 정한 시작 시각(분) */
  dayStarts: ReadonlyMap<number, number>;
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  votes: ReadonlyMap<string, readonly Voter[]>;
  /** 핀 id → 댓글 수(결정 0059) */
  comments: ReadonlyMap<string, CommentCount>;
  participants: readonly Participant[];
  /** 남이 고른 핀. 핀 id → 고른 사람 색 */
  selections: ReadonlyMap<string, string>;
  selectedId: string | null;
  canEdit: boolean;
  /** 확정 장소를 Day의 두 이웃 사이로 옮긴다. 썼으면 true다 */
  onMove: (pinId: string, day: number, at: Neighbors) => boolean;
  /** 후보를 Day의 두 이웃 사이에 확정한다. 썼으면 true다 */
  onConfirm: (pinId: string, day: number, at: Neighbors) => boolean;
  /** Day를 뺀다. 확정은 그대로다 */
  onClearDay: (pinId: string) => boolean;
  onSelect: (pinId: string) => void;
  onRetry: (row: PinRow) => void;
}) {
  const boardRef = useRef<HTMLDivElement>(null);
  const [announce, setAnnounce] = useState("");
  const effectOf = (pinId: string, fromCandidate: boolean) =>
    dropEffect(
      pins.find((pin) => pin.id === pinId),
      fromCandidate,
    );

  const apply = (
    pinId: string,
    label: string,
    drop: BoardDrop,
    fromCandidate: boolean,
  ): boolean => {
    const effect = effectOf(pinId, fromCandidate);
    if (!canEdit || drop === null || effect === null) {
      return false;
    }
    const write = effect === "confirm" ? onConfirm : onMove;
    const done =
      drop.kind === "place"
        ? write(pinId, drop.day, { before: drop.before, after: drop.after })
        : onClearDay(pinId);
    if (done) {
      setAnnounce(dropMessage(label, drop, effect === "confirm"));
    }
    return done;
  };

  const labelOf = (pinId: string) =>
    buildRowsFor([pinId], pins, places, votes)[0]?.label ?? "";
  const { drag, grip, card } = useRouteDrag((pinId, target, fromCandidate) =>
    apply(
      pinId,
      labelOf(pinId),
      boardDrop(route, pinId, target),
      fromCandidate,
    ),
  );
  useEdgeScroll(boardRef, drag);

  // 키보드로 옮기면 카드가 다른 칸에 새로 생기며 포커스를 잃는다. 옮긴 카드의 손잡이로 한 번 돌려놓는다.
  const refocus = useRef<string | null>(null);
  useEffect(() => {
    const id = refocus.current;
    if (id === null) {
      return;
    }
    refocus.current = null;
    const handle = [
      ...(boardRef.current?.querySelectorAll<HTMLElement>("[data-grip]") ?? []),
    ].find((element) => element.dataset.grip === id);
    handle?.focus();
  });

  const onGripKey = (row: PinRow, event: KeyboardEvent) => {
    const day = route.dayOf.get(row.id) ?? null;
    let drop: BoardDrop;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      drop = sideStep(
        route,
        row.id,
        days.length,
        event.key === "ArrowLeft" ? -1 : 1,
      );
    } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      const step =
        day === null
          ? null
          : stepNeighbors(
              route.days.get(day) ?? [],
              row.id,
              event.key === "ArrowUp" ? -1 : 1,
            );
      drop =
        step === null || day === null ? null : { kind: "place", day, ...step };
    } else {
      return;
    }
    event.preventDefault();
    if (apply(row.id, row.label, drop, row.status === "candidate")) {
      refocus.current = row.id;
    }
  };

  const target: RouteDropTarget | null = drag?.target ?? null;
  const dragEffect =
    drag === null ? null : effectOf(drag.pinId, drag.fromCandidate);
  const clearing =
    drag !== null && target?.kind === "unscheduled"
      ? boardDrop(route, drag.pinId, target) !== null
      : false;

  const renderCard = (
    row: PinRow,
    {
      badge,
      note,
      time,
      movable = canEdit,
      inDay = false,
      rejected = false,
    }: {
      badge: ReactNode;
      note: ReactNode;
      /** 방문 시각. 이름보다 먼저 보인다 */
      time?: string | undefined;
      movable?: boolean;
      inDay?: boolean;
      rejected?: boolean;
    },
  ) => {
    const ring = selections.get(row.id);
    const classes = ["board-card"];
    if (movable) {
      classes.push("movable");
    }
    if (drag?.pinId === row.id) {
      classes.push("dragging");
    }
    if (rejected) {
      classes.push("rejected");
    }
    if (ring) {
      classes.push("picked");
    }
    return (
      <li
        className={classes.join(" ")}
        style={ring ? ({ "--ring": ring } as CSSProperties) : undefined}
        {...(inDay ? { [DROP_ATTRIBUTES.row]: row.id } : {})}
        {...(movable
          ? card(row.id, row.label, row.status === "candidate")
          : {})}
      >
        {movable && (
          <button
            type="button"
            className="route-grip"
            data-grip={row.id}
            aria-label={`${row.label} 옮기기`}
            aria-describedby="board-grip-help"
            onKeyDown={(event) => onGripKey(row, event)}
            {...grip(row.id, row.label, row.status === "candidate")}
          >
            <GripIcon />
          </button>
        )}
        <button
          type="button"
          className="board-card-main"
          {...{ [CARD_MAIN]: "" }}
          aria-current={row.id === selectedId ? "true" : undefined}
          onClick={() => onSelect(row.id)}
        >
          {badge}
          <span className="pin-row-text">
            <strong>
              {time && (
                <>
                  <span className="visually-hidden">방문 시각 </span>
                  <span className="board-time">{time}</span>{" "}
                </>
              )}
              {row.label}
            </strong>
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
          {row.status === "candidate" && (
            <VoterAvatars ids={row.voters} participants={participants} />
          )}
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
      </li>
    );
  };

  const iconBadge = (row: PinRow, look = "") => (
    <span className={look ? `pin-row-icon ${look}` : "pin-row-icon"}>
      <CategoryIcon category={row.category} />
    </span>
  );

  const renderStay = (pinId: string | null, note: string) => {
    const row =
      pinId === null
        ? undefined
        : buildRowsFor(
            [pinId],
            pins,
            places,
            votes,
            lodgingStates,
            comments,
          )[0];
    return row
      ? renderCard(row, {
          badge: iconBadge(row, "pin-row-stay"),
          note,
          movable: false,
        })
      : null;
  };

  const renderDay = (day: TripDay) => {
    const plan = dayPlan(route, lodging, day.number);
    const rows = buildRowsFor(
      plan.stops,
      pins,
      places,
      votes,
      undefined,
      comments,
    );
    const legs = planLegs(plan, pins, places);
    const arriveAt = visitTimes(plan.stops, pins);
    const times = boardDayTexts(plan, pins, dayStarts.get(day.number) ?? null);
    const color = dayColor(day.number);
    const sameStay = rows.length === 0 && plan.start === plan.end;
    const at =
      dragEffect !== null &&
      target?.kind === "list" &&
      target.day === day.number
        ? target.index
        : null;
    const shown = rows.filter((row) => row.id !== drag?.pinId);
    const slot = (index: number) =>
      at === index ? (
        <li className="board-slot" aria-hidden="true">
          {dropHint(day.number, index, dragEffect === "confirm")}
        </li>
      ) : null;
    const hasLeg = legs.end !== null || legs.legs.some((leg) => leg !== null);

    return (
      <section
        key={day.number}
        className={at === null ? "board-column" : "board-column over"}
        aria-label={`Day ${day.number}`}
        {...{ [DROP_ATTRIBUTES.list]: day.number }}
      >
        <h2 className="board-column-head">
          <i style={{ background: color }} aria-hidden="true" />
          Day {day.number}
          <span className="faint">
            {formatDate(day.date)} · {rows.length}곳
          </span>
        </h2>
        <ul
          className="board-cards"
          aria-label={`Day ${day.number} 카드`}
          {...{ [SCROLL_COLUMN]: "" }}
        >
          {renderStay(plan.start, sameStay ? "숙소" : "숙소에서 출발")}
          {rows.map((row, index) => {
            const leg = legs.legs[index] ?? null;
            const shownIndex = shown.indexOf(row);
            return (
              <Fragment key={row.id}>
                {shownIndex >= 0 && slot(shownIndex)}
                {leg !== null && (
                  <li className="board-gap">직선 {formatKm(leg)}</li>
                )}
                {renderCard(row, {
                  badge: (
                    <StopNumber
                      number={index + 1}
                      color={color}
                      open={row.slot?.open ?? false}
                    />
                  ),
                  note: row.slot?.note ?? CATEGORY_LABELS[row.category],
                  time: arriveAt.get(row.id),
                  inDay: true,
                })}
              </Fragment>
            );
          })}
          {slot(shown.length)}
          {rows.length === 0 && at === null && (
            <li
              className={
                canEdit ? "board-empty board-empty-drop" : "board-empty"
              }
            >
              {canEdit ? "카드를 여기로 끌어 넣어요." : "아직 장소가 없어요."}
            </li>
          )}
          {legs.end !== null && (
            <li className="board-gap">직선 {formatKm(legs.end)}</li>
          )}
          {!sameStay && renderStay(plan.end, "숙소에서 묵어요")}
        </ul>
        {(hasLeg || times.text || times.long) && (
          <p className="board-foot sub">
            {[hasLeg && `직선 거리 합 ${formatKm(legs.total)}`, times.text]
              .filter(Boolean)
              .join(" · ")}
            {times.long && <span className="schedule-long">{times.long}</span>}
          </p>
        )}
      </section>
    );
  };

  const hasLodging = candidates.some((row) => row.category === "lodging");

  return (
    <section className="trip-board" aria-label="보드">
      <header className="board-head">{header}</header>
      <div ref={boardRef} className="board-columns">
        <section
          className={
            clearing
              ? "board-column board-candidates over"
              : "board-column board-candidates"
          }
          aria-label="후보"
          {...{ [DROP_ATTRIBUTES.unscheduled]: "" }}
        >
          <h2 className="board-column-head">
            후보
            <span className="faint">득표순 · {candidates.length}곳</span>
          </h2>
          <ul
            className="board-cards"
            aria-label="후보 카드"
            {...{ [SCROLL_COLUMN]: "" }}
          >
            {candidates.map((row) => {
              const rejected = lodgingStates.get(row.id)?.status === "rejected";
              return (
                <Fragment key={row.id}>
                  {renderCard(row, {
                    badge: iconBadge(row),
                    note: (
                      <>
                        {CATEGORY_LABELS[row.category]}
                        {" · "}
                        <span
                          className={
                            row.voters.length > 0 && !rejected
                              ? "board-votes"
                              : undefined
                          }
                        >
                          {row.voters.length}표
                        </span>
                        {rejected && " · 탈락"}
                      </>
                    ),
                    movable: canEdit && row.category !== "lodging",
                    rejected,
                  })}
                </Fragment>
              );
            })}
            {candidates.length === 0 && (
              <li className="board-empty">남은 후보가 없어요.</li>
            )}
          </ul>
          {canEdit && hasLodging && (
            <p className="board-note faint">
              숙소는 숙소 비교에서 밤을 골라 확정해요.
            </p>
          )}
          {(unscheduled.length > 0 || clearing) && (
            <div className="board-unscheduled">
              <h3 className="list-title">Day를 정하지 않은 확정 장소</h3>
              <ul
                className="board-cards"
                aria-label="Day를 정하지 않은 확정 장소 카드"
                {...{ [SCROLL_COLUMN]: "" }}
              >
                {clearing && (
                  <li className="board-slot" aria-hidden="true">
                    여기에 놓으면 Day만 빠져요. 확정은 그대로예요
                  </li>
                )}
                {unscheduled.map((row) => (
                  <Fragment key={row.id}>
                    {renderCard(row, {
                      badge: iconBadge(row, "pin-row-confirmed"),
                      note: `${CATEGORY_LABELS[row.category]} · 확정`,
                    })}
                  </Fragment>
                ))}
              </ul>
            </div>
          )}
        </section>
        {days.map(renderDay)}
      </div>

      {canEdit && (
        <p id="board-grip-help" className="visually-hidden">
          위아래 화살표로 순서를, 왼쪽과 오른쪽 화살표로 칸을 바꿔요.
        </p>
      )}
      <p className="visually-hidden" role="status" aria-live="polite">
        {announce}
      </p>
      {drag && (
        <div
          className="route-drag-ghost"
          style={{ left: drag.x, top: drag.y }}
          aria-hidden="true"
        >
          {drag.label}
        </div>
      )}
    </section>
  );
}
