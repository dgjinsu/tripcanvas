import { Fragment, useCallback, useState, useSyncExternalStore } from "react";
import type { Pin } from "../collab/pins";
import { formatKm } from "../geo/distance";
import { CategoryIcon } from "../map/CategoryIcon";
import { formatDate, type TripDay } from "../trip/days";
import { NextTravel, type WriteLegTime } from "./DayTravel";
import { manualOf, resolveLegTime, type ManualLegTimes } from "./legTimeViews";
import { LOCATED_TEXT, type PinRow } from "./pinViews";
import { scheduleTexts, type StopClock } from "./scheduleViews";
import { StopNumber } from "./StopNumber";
import { StopTime } from "./StopTime";
import type { PlanLeg, PlanLegs, PlanSegments } from "./routeViews";
import {
  kakaoRouteLink,
  naverSearchLink,
  nextStopId,
  type SheetMode,
} from "./todayViews";
import type { TravelTimeStore } from "./travelTimeStore";
import type { ScheduleInput } from "../trip/schedule";
import { manualLegText, TRAVEL_TIME_ATTRIBUTION } from "../trip/travelTime";
import { googleRouteLink } from "../trip/mapLinks";
import { deviceOffset, localTimeNote } from "../trip/timeZones";
import { useOverseas } from "./overseasContext";
import "./today.css";

// 휴대폰 시트의 오늘 모드(결정 0049). 시안은 화면 시안 M13-Today다(docs/mockups/README.md).

/** 시트가 오늘만 보여 줄지 전체 일정을 보여 줄지 바꾸는 단추. 여행 기간 안에만 둔다 */
export function TodaySwitch({
  mode,
  onMode,
}: {
  mode: SheetMode;
  onMode: (mode: SheetMode) => void;
}) {
  return (
    <div className="today-switch" role="group" aria-label="보는 일정">
      {(
        [
          ["today", "오늘"],
          ["all", "전체 일정"],
        ] as const
      ).map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          onClick={() => onMode(value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

const MINUTE_MS = 60_000;

/**
 * 이 기기와 여행지의 시계가 다를 때만 여행지의 지금 시각을 적는다(결정 0095). `현지 09:30`이다.
 * 일정의 시각(시작, 방문, 도착)도 그곳의 벽시계라서 이것과 견준다. 분이 바뀔 때와 화면으로 돌아올 때 다시 센다.
 */
function LocalTime({ now, zone }: { now: () => number; zone: string }) {
  const subscribe = useCallback(
    (listener: () => void) => {
      let timer: ReturnType<typeof setTimeout>;
      const wait = () => {
        timer = setTimeout(
          () => {
            listener();
            wait();
          },
          MINUTE_MS - (now() % MINUTE_MS),
        );
      };
      const onVisible = () => {
        if (document.visibilityState === "visible") {
          clearTimeout(timer);
          listener();
          wait();
        }
      };
      wait();
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisible);
      };
    },
    [now],
  );
  const note = useSyncExternalStore(subscribe, () => {
    const at = now();
    return localTimeNote(at, zone, deviceOffset(at));
  });
  return (
    note && (
      <span
        className="chip accent today-local"
        title="여행지의 지금 시각이에요. 일정의 시각도 현지 시각이에요."
      >
        {note}
      </span>
    )
  );
}

/**
 * 오늘 갈 곳. 다음 장소 카드와 그날 동선을 보여 준다.
 * 거리와 이동 시간은 동선의 앞 장소에서 잰 것이다. 내 위치는 쓰지 않는다.
 * 이동 시간은 다음 장소까지만 부르고 적는다. 동선에는 사람이 적은 시간만 보여 준다(결정 0104).
 * 도착과 출발은 계획한 시각이다(결정 0058). 늦어져도 다시 세지 않는다. 여기서는 고치지 않는다.
 * 숙소는 여러 날에 나와서 다녀왔다고 표시하지 않는다.
 */
export function TodayPanel({
  day,
  ready,
  rows,
  start,
  end,
  legs,
  segments,
  schedule,
  travelTimes,
  legTimes,
  onLegTime,
  pins,
  color,
  visited,
  canEdit,
  now,
  timeZone,
  onVisited,
  onSelect,
  onRetry,
  pageOpener,
}: {
  day: TripDay;
  /** 여행 문서를 받았는지. 받기 전에는 장소가 없다고 하지 않는다 */
  ready: boolean;
  rows: readonly PinRow[];
  /** 전날 밤 숙소 */
  start: PinRow | null;
  /** 그날 밤 숙소 */
  end: PinRow | null;
  legs: PlanLegs;
  segments: PlanSegments;
  schedule: ScheduleInput<PlanLeg>;
  travelTimes: TravelTimeStore;
  /** 사람이 적은 구간 시간(결정 0104) */
  legTimes: ManualLegTimes;
  /** 보기 권한이면 null이다 */
  onLegTime: WriteLegTime | null;
  pins: readonly Pin[];
  color: string;
  visited: ReadonlySet<string>;
  canEdit: boolean;
  /** 지금(밀리초). 렌더마다 같은 함수다 */
  now: () => number;
  /** 여행지의 시간대(결정 0095). 일정의 시각은 이 시간대의 벽시계다 */
  timeZone: string;
  onVisited: (pinId: string) => void;
  onSelect: (pinId: string) => void;
  onRetry: (row: PinRow) => void;
  /** 그 장소의 핀 페이지를 여는 함수. 페이지를 열 수 없는 핀이면 null이다 */
  pageOpener: (pinId: string) => (() => void) | null;
}) {
  const [announce, setAnnounce] = useState("");
  const nextId = nextStopId(
    rows.map((row) => row.id),
    visited,
  );
  const nextIndex = rows.findIndex((row) => row.id === nextId);
  const next = rows[nextIndex] ?? null;
  const openPage = next && pageOpener(next.id);
  const nextLeg = legs.legs[nextIndex] ?? null;
  const nextSegment = segments.legs[nextIndex] ?? null;
  const left = rows.filter((row) => !visited.has(row.id)).length;
  const measured = legs.end !== null || legs.legs.some((leg) => leg !== null);
  const pinOf = (row: PinRow) => pins.find((pin) => pin.id === row.id) ?? null;
  // 장소 없이 같은 숙소에서 자고 일어나는 날은 한 줄만 그린다(DayRoute와 같다).
  const endRow = rows.length === 0 && end?.id === start?.id ? null : end;

  // 시간표는 받은 이동 시간을 읽기만 한다. 줄을 정리하는 useTravelTimes는 부르는 쪽(NextTravel)만 쓴다.
  const travelState = useSyncExternalStore(
    travelTimes.subscribe,
    travelTimes.getSnapshot,
  );
  const timeOf = (leg: PlanLeg) => resolveLegTime(legTimes, travelState, leg);
  const times = scheduleTexts(schedule, timeOf);
  // 시각을 하나도 모르는 날에는 시각 칸을 비워 두지 않는다.
  const timed = times.clocked || times.leaveClock !== null;
  const usesTravel =
    timed &&
    [...schedule.legs, schedule.endLeg].some(
      (leg) => leg !== null && timeOf(leg).kind === "ok",
    );
  /** 동선 줄 사이의 글. 직선 거리와 사람이 적은 시간이다 */
  const gapText = (meters: number | null, leg: PlanLeg | null) => {
    const written = leg && manualOf(legTimes, leg);
    const parts = [
      meters !== null && `직선 ${formatKm(meters)}`,
      written && manualLegText(written),
    ].filter(Boolean);
    return (
      parts.length > 0 && <li className="route-gap">{parts.join(" · ")}</li>
    );
  };
  const toggle = (row: PinRow) => {
    const done = !visited.has(row.id);
    onVisited(row.id);
    setAnnounce(
      done
        ? `${row.label}: 다녀왔다고 표시했어요.`
        : `${row.label}: 표시를 취소했어요.`,
    );
  };

  return (
    <section className="today-panel" aria-label="오늘 일정">
      <div className="today-head">
        <h2>
          Day {day.number} · {formatDate(day.date)}
        </h2>
        <LocalTime now={now} zone={timeZone} />
        {rows.length > 0 && (
          <span className="faint">
            {[
              left > 0 ? `${left}곳 남음` : `${rows.length}곳`,
              measured && `직선 ${formatKm(legs.total)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        )}
      </div>

      {next ? (
        <div className="today-next" role="group" aria-label="다음 장소">
          <PlaceHead
            note={["다음 장소", nextLeg !== null && `직선 ${formatKm(nextLeg)}`]
              .filter(Boolean)
              .join(" · ")}
            time={times.clocks[nextIndex] ?? null}
            row={next}
            number={nextIndex + 1}
            color={color}
            onSelect={onSelect}
            onRetry={onRetry}
          />
          {nextSegment && (
            <NextTravel
              store={travelTimes}
              leg={nextSegment}
              label={next.label}
              manual={legTimes}
              onManual={onLegTime}
            />
          )}
          <RouteLinks pin={pinOf(next)} label={next.label} />
          <div className="today-actions">
            <button type="button" className="btn" onClick={() => toggle(next)}>
              다녀왔어요
            </button>
            {openPage &&
              (canEdit ? ["사진 올리기", "메모"] : ["페이지 보기"]).map(
                (text) => (
                  <button
                    key={text}
                    type="button"
                    className="btn"
                    onClick={openPage}
                  >
                    {text}
                  </button>
                ),
              )}
          </div>
        </div>
      ) : rows.length > 0 ? (
        <div className="today-next" role="group" aria-label="오늘 일정 끝">
          <strong>오늘 장소를 모두 다녀왔어요.</strong>
          {end && (
            <>
              <PlaceHead
                note={[
                  "숙소로 돌아가요",
                  legs.end !== null && `직선 ${formatKm(legs.end)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
                time={times.lodgingClock}
                row={end}
                number={null}
                color={color}
                onSelect={onSelect}
                onRetry={onRetry}
              />
              {segments.end && (
                <NextTravel
                  store={travelTimes}
                  leg={segments.end}
                  label={end.label}
                  manual={legTimes}
                  onManual={onLegTime}
                />
              )}
              <RouteLinks pin={pinOf(end)} label={end.label} />
            </>
          )}
        </div>
      ) : (
        <p className="today-empty">
          {ready
            ? "오늘 동선에 넣은 장소가 없어요. 전체 일정에서 다른 날을 볼 수 있어요."
            : "일정을 불러오는 중이에요."}
        </p>
      )}

      {(rows.length > 0 || start || endRow) && (
        <ol
          className={
            timed ? "pin-list today-list today-timed" : "pin-list today-list"
          }
          aria-label="오늘 동선"
        >
          {start && (
            <StayRow
              row={start}
              timed={timed}
              time={times.leaveClock}
              note={rows.length === 0 && !endRow ? "숙소" : "숙소에서 출발"}
              onSelect={onSelect}
            />
          )}
          {rows.map((row, index) => {
            const done = visited.has(row.id);
            const leg = legs.legs[index] ?? null;
            const clock = times.clocks[index] ?? null;
            const stay = times.stays[index];
            const late = times.late[index];
            return (
              <Fragment key={row.id}>
                {gapText(leg, segments.legs[index] ?? null)}
                <li
                  className={done ? "pin-row today-done" : "pin-row"}
                  aria-current={row.id === nextId ? "step" : undefined}
                >
                  <button
                    type="button"
                    className="pin-row-main"
                    onClick={() => onSelect(row.id)}
                  >
                    {timed && <StopTime clock={clock} label={row.label} />}
                    {clock && (
                      <span className="visually-hidden">{clock.full} </span>
                    )}
                    {done ? (
                      <span className="pin-row-icon pin-row-number">
                        {index + 1}
                      </span>
                    ) : (
                      <StopNumber
                        number={index + 1}
                        color={color}
                        open={row.slot?.open ?? false}
                      />
                    )}
                    <span className="pin-row-text">
                      <strong>{row.label}</strong>
                      {row.slot && (
                        <span className="faint">{row.slot.note}</span>
                      )}
                      {stay && <span className="sub">{stay}</span>}
                      {!done && late && (
                        <span className="schedule-late">{late}</span>
                      )}
                      {row.located !== "ok" && (
                        <span className="faint">
                          {LOCATED_TEXT[row.located]}
                        </span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="today-check"
                    aria-pressed={done}
                    aria-label={`${row.label} 다녀왔어요`}
                    title={done ? "표시 취소" : "다녀왔어요"}
                    onClick={() => toggle(row)}
                  >
                    <span>
                      <CheckIcon />
                    </span>
                  </button>
                </li>
              </Fragment>
            );
          })}
          {endRow && gapText(legs.end, segments.end)}
          {endRow && (
            <StayRow
              row={endRow}
              timed={timed}
              time={times.lodgingClock}
              note="숙소에서 묵어요"
              onSelect={onSelect}
            />
          )}
        </ol>
      )}
      {usesTravel && <p className="travel-source">{TRAVEL_TIME_ATTRIBUTION}</p>}
      {rows.length > 0 && (
        <p className="faint">
          다녀온 곳은 체크해요. 표시는 이 기기에만 남아요.
        </p>
      )}
      <p className="visually-hidden" role="status">
        {announce}
      </p>
    </section>
  );
}

/** 카드 맨 앞의 시각. 가장 크게 보인다. 계산한 시각에는 "계획"을 붙인다(결정 0058) */
function NextTime({ time }: { time: StopClock }) {
  const text = time.fixed ? time.full : `계획 ${time.full}`;
  return (
    <span className="today-next-time">
      <span className="visually-hidden">{text} </span>
      <span className="today-time-note" aria-hidden="true">
        {time.fixed ? "방문 시각" : `계획 ${time.tag ?? ""}`}
      </span>
      <b aria-hidden="true">{time.time}</b>
    </span>
  );
}

/** 카드 맨 위. 작은 안내, 시각, 장소 이름. 누르면 지도에서 보고 핀 카드를 연다 */
function PlaceHead({
  note,
  time,
  row,
  number,
  color,
  onSelect,
  onRetry,
}: {
  note: string;
  time: StopClock | null;
  row: PinRow;
  /** 동선 번호. 숙소면 null이고 집 아이콘을 그린다 */
  number: number | null;
  color: string;
  onSelect: (pinId: string) => void;
  onRetry: (row: PinRow) => void;
}) {
  return (
    <div className="today-place">
      <button
        type="button"
        className="today-place-main"
        onClick={() => onSelect(row.id)}
      >
        {time && <NextTime time={time} />}
        {number !== null ? (
          <StopNumber
            number={number}
            color={color}
            open={row.slot?.open ?? false}
          />
        ) : (
          <span className="pin-row-icon pin-row-stay">
            <CategoryIcon category="lodging" />
          </span>
        )}
        <span className="today-place-text">
          <span className="today-note">{note}</span>
          <strong>{row.label}</strong>
          {row.slot && <span className="today-note">{row.slot.note}</span>}
          {row.located !== "ok" && (
            <span className="today-note">{LOCATED_TEXT[row.located]}</span>
          )}
        </span>
      </button>
      {row.located === "error" && (
        <button
          type="button"
          className="btn"
          aria-label={`${row.label} 다시 찾기`}
          onClick={() => onRetry(row)}
        >
          다시 찾기
        </button>
      )}
    </div>
  );
}

/**
 * 길찾기는 지도 앱에 맡긴다. 네이버 지도에는 사람이 쓴 글만 넘긴다(결정 0007).
 * 해외 여행은 카카오맵과 네이버 지도 대신 구글 지도로 길을 찾는다(결정 0088). 카카오 핀만 카카오맵이다.
 */
function RouteLinks({ pin, label }: { pin: Pin | null; label: string }) {
  const overseas = useOverseas();
  if (overseas && pin?.kind === "dropped") {
    if (!pin.position) {
      return null;
    }
    return (
      <div className="today-links">
        <a
          className="btn today-kakao"
          href={googleRouteLink(pin.position)}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${label} 구글 지도로 길찾기`}
        >
          구글 지도로 길찾기
        </a>
      </div>
    );
  }
  const kakao = pin && kakaoRouteLink(pin);
  const naver = overseas ? null : pin && naverSearchLink(pin);
  if (!kakao && !naver) {
    return null;
  }
  return (
    <div className="today-links">
      {kakao && (
        <a
          className="btn today-kakao"
          href={kakao}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${label} 카카오맵으로 길찾기`}
        >
          카카오맵으로 길찾기
        </a>
      )}
      {naver && (
        <a
          className="btn"
          href={naver}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={`${label} 네이버 지도에서 찾기`}
        >
          네이버 지도
        </a>
      )}
    </div>
  );
}

/** 시작이나 끝 숙소. 다녀왔어요 단추가 없다 */
function StayRow({
  row,
  timed,
  time,
  note,
  onSelect,
}: {
  row: PinRow;
  /** 이 목록에 시각 칸이 있는지 */
  timed: boolean;
  time: StopClock | null;
  note: string;
  onSelect: (pinId: string) => void;
}) {
  return (
    <li className="pin-row route-lodging">
      <button
        type="button"
        className="pin-row-main"
        onClick={() => onSelect(row.id)}
      >
        {timed && <StopTime clock={time} label={row.label} />}
        {time && <span className="visually-hidden">{time.full} </span>}
        <span className="pin-row-icon pin-row-stay">
          <CategoryIcon category="lodging" />
        </span>
        <span className="pin-row-text">
          <strong>{row.label}</strong>
          <span className="faint">
            {note}
            {row.located !== "ok" && ` · ${LOCATED_TEXT[row.located]}`}
          </span>
        </span>
      </button>
    </li>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
