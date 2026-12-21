import type { ReactNode } from "react";
import {
  formatDuration,
  legTimeText,
  totalSeconds,
  TRAVEL_MODE_LABELS,
  TRAVEL_MODES,
  TRAVEL_TIME_ATTRIBUTION,
  type LegTime,
  type TravelLeg,
} from "../trip/travelTime";
import type { PlanSegments } from "./routeViews";
import {
  legTime,
  type TravelTimes,
  type TravelTimeStore,
} from "./travelTimeStore";
import { useTravelTimes } from "./useTravelTimes";
import "./travelTime.css";

// 구간 이동 시간(결정 0050). 사람이 눌렀을 때만 부른다. 받은 값은 저장소의 메모리에만 있다.

/** 동선 줄 사이와 맨 아래에 붙일 이동 시간. `DayRoute`가 그린다 */
export interface RouteTravel {
  /** 직선 거리 뒤에 붙인다. `label`은 도착하는 곳의 이름이다 */
  gap: (at: number | "end", label: string) => ReactNode;
  /** 하루 합. 모든 구간을 알 때만 있다 */
  total: string | null;
  /** 구간의 이동 시간. 시간표(결정 0058)가 읽는다. 부르지 않는다 */
  timeOf: (leg: TravelLeg) => LegTime;
}

/**
 * 한 Day의 이동 시간. 구간 글을 `children`에 넘기고, 종류 고르기와 `이동 시간 보기`를 동선 아래에 그린다.
 * 저장소를 여기서 구독한다. 값이 올 때마다 지도 화면 전체를 다시 그리지 않는다.
 */
export function DayTravel({
  store,
  segments,
  children,
}: {
  store: TravelTimeStore;
  segments: PlanSegments;
  children: (travel: RouteTravel) => ReactNode;
}) {
  const legs = [...segments.legs, segments.end].filter((leg) => leg !== null);
  const state = useTravelTimes(store, legs);
  const times = legs.map((leg) => legTime(state, leg));
  const is = (...kinds: LegTime["kind"][]) =>
    times.some((time) => kinds.includes(time.kind));
  const seconds = segments.complete ? totalSeconds(times) : null;
  // 한 번 본 Day에서 순서가 바뀌면 새로 생긴 구간에만 작은 단추를 둔다. 보기 전에는 위의 단추 하나뿐이다.
  const asked = is("loading", "ok", "none", "failed");

  const gap: RouteTravel["gap"] = (at, label) => {
    const leg = at === "end" ? segments.end : segments.legs[at];
    if (!leg || !asked) {
      return null;
    }
    const time = legTime(state, leg);
    const text = legTimeText(state.mode, time);
    if (text !== null) {
      return ` · ${text}`;
    }
    const failed = time.kind === "failed";
    return (
      <>
        {failed ? " · 시간을 못 받았어요 " : " · "}
        <button
          type="button"
          className="travel-leg-button"
          aria-label={`${label}까지 이동 시간 ${failed ? "다시 보기" : "보기"}`}
          onClick={() => store.request([leg])}
        >
          {failed ? "다시" : "이동 시간 보기"}
        </button>
      </>
    );
  };

  return (
    <>
      {children({
        gap,
        timeOf: (leg) => legTime(state, leg),
        total:
          seconds !== null && seconds > 0
            ? `이동 약 ${formatDuration(seconds)}`
            : null,
      })}
      {store.askable && times.some((time) => time.kind !== "same") && (
        <div className="travel-bar">
          <ModeButtons state={state} store={store} />
          {is("loading") ? (
            <span className="faint">찾는 중</span>
          ) : (
            is("unknown", "failed") && (
              <button
                type="button"
                className="btn small"
                onClick={() => store.request(legs)}
              >
                이동 시간 보기
              </button>
            )
          )}
        </div>
      )}
      <Notice state={state} />
      {is("ok") && <p className="travel-source">{TRAVEL_TIME_ATTRIBUTION}</p>}
      <p className="visually-hidden" role="status">
        {asked && doneText(times, seconds)}
      </p>
    </>
  );
}

/** 부르기가 끝나면 한 번 읽어 줄 글. 구간마다 읽지 않는다 */
function doneText(times: readonly LegTime[], seconds: number | null): string {
  if (times.some((time) => time.kind === "loading")) {
    return "이동 시간을 찾는 중이에요.";
  }
  if (times.some((time) => time.kind === "failed")) {
    return "받지 못한 이동 시간이 있어요.";
  }
  if (times.some((time) => time.kind === "unknown")) {
    return "";
  }
  return seconds !== null && seconds > 0
    ? `이동 시간을 찾았어요. 모두 약 ${formatDuration(seconds)}이에요.`
    : "이동 시간을 찾았어요.";
}

/** 오늘 모드의 다음 장소까지 가는 시간. 이 구간 하나만 부른다(결정 0049) */
export function NextTravel({
  store,
  leg,
}: {
  store: TravelTimeStore;
  leg: TravelLeg;
}) {
  const state = useTravelTimes(store, [leg]);
  const time = legTime(state, leg);
  const failed = time.kind === "failed";
  if (!store.askable || time.kind === "same") {
    return null;
  }
  return (
    <div className="travel-next">
      <div className="travel-bar">
        <ModeButtons state={state} store={store} />
        {(failed || time.kind === "unknown") && (
          <button
            type="button"
            className="btn"
            onClick={() => store.request([leg])}
          >
            {failed ? "다시" : "이동 시간 보기"}
          </button>
        )}
        <strong role="status">{legTimeText(state.mode, time)}</strong>
      </div>
      {failed && (
        <p className="travel-notice" role="status">
          이동 시간을 받지 못했어요.
        </p>
      )}
      <Notice state={state} />
      {time.kind === "ok" && (
        <p className="travel-source">{TRAVEL_TIME_ATTRIBUTION}</p>
      )}
    </div>
  );
}

function ModeButtons({
  state,
  store,
}: {
  state: TravelTimes;
  store: TravelTimeStore;
}) {
  return (
    <div className="segment" role="group" aria-label="이동 방법">
      {TRAVEL_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={state.mode === mode}
          onClick={() => store.setMode(mode)}
        >
          {TRAVEL_MODE_LABELS[mode]}
        </button>
      ))}
    </div>
  );
}

/** 더 부를 수 없을 때의 안내 */
function Notice({ state }: { state: TravelTimes }) {
  const text = state.notices[state.mode];
  return text ? (
    <p className="travel-notice" role="status">
      {text}
    </p>
  ) : null;
}
