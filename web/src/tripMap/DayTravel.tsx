import { Fragment, type ReactNode } from "react";
import { legTimeKey } from "../collab/legTimes";
import {
  formatDuration,
  legTimeText,
  totalSeconds,
  TRAVEL_MODE_LABELS,
  TRAVEL_MODES,
  TRAVEL_TIME_ATTRIBUTION,
  type ManualLegTime,
  type ResolvedLegTime,
  type TravelLeg,
} from "../trip/travelTime";
import { LegTimeEdit } from "./LegTimeEdit";
import {
  kakaoLegs,
  manualOf,
  resolveLegTime,
  type ManualLegTimes,
} from "./legTimeViews";
import type { PlanLeg, PlanSegments } from "./routeViews";
import {
  legTime,
  type TravelTimes,
  type TravelTimeStore,
} from "./travelTimeStore";
import { useTravelTimes } from "./useTravelTimes";
import "./travelTime.css";

// 구간 이동 시간(결정 0050, 0104). 카카오 길찾기는 사람이 눌렀을 때만 부르고 받은 값은 저장소의 메모리에만 있다.
// 사람이 적은 시간은 문서에 있다. 적은 구간은 카카오 값 대신 그 값을 보여 주고 카카오에 묻지 않는다.

/** 사람이 적은 구간 시간을 쓴다. 보기 권한이면 null이다 */
export type WriteLegTime = (leg: PlanLeg, value: ManualLegTime | null) => void;

/** 동선 줄 사이와 맨 아래에 붙일 이동 시간. `DayRoute`가 그린다 */
export interface RouteTravel {
  /** 구간 줄에 직선 거리 뒤로 이어 적을 것들. `label`은 도착하는 곳의 이름이다. 없으면 빈 배열이다 */
  gap: (at: number | "end", label: string) => ReactNode[];
  /** 하루 합. 모든 구간을 알 때만 있다 */
  total: string | null;
  /** 구간의 이동 시간. 시간표(결정 0058)가 읽는다. 부르지 않는다 */
  timeOf: (leg: PlanLeg) => ResolvedLegTime;
}

/**
 * 한 Day의 이동 시간. 구간 글을 `children`에 넘기고, 종류 고르기와 `이동 시간 보기`를 동선 아래에 그린다.
 * 저장소를 여기서 구독한다. 값이 올 때마다 지도 화면 전체를 다시 그리지 않는다.
 */
export function DayTravel({
  store,
  segments,
  manual,
  onManual,
  children,
}: {
  store: TravelTimeStore;
  segments: PlanSegments;
  manual: ManualLegTimes;
  onManual: WriteLegTime | null;
  children: (travel: RouteTravel) => ReactNode;
}) {
  const all = [...segments.legs, segments.end].filter((leg) => leg !== null);
  // 사람이 적은 구간은 묻지 않는다. 기다리는 줄에 있었으면 뺀다.
  const asking = kakaoLegs(all, manual);
  const state = useTravelTimes(store, asking);
  const timeOf = (leg: PlanLeg) => resolveLegTime(manual, state, leg);
  const times = all.map(timeOf);
  const kakaoTimes = asking.map((leg) => legTime(state, leg));
  const is = (...kinds: ResolvedLegTime["kind"][]) =>
    kakaoTimes.some((time) => kinds.includes(time.kind));
  const seconds = totalSeconds(times);
  // 한 번 본 Day에서 순서가 바뀌면 새로 생긴 구간에만 작은 단추를 둔다. 보기 전에는 위의 단추 하나뿐이다.
  const asked = is("loading", "ok", "none", "failed");

  /** 카카오 값의 글이나 단추 */
  const kakaoGap = (leg: TravelLeg, label: string): ReactNode => {
    const time = legTime(state, leg);
    const text = legTimeText(state.mode, time);
    if (text !== null) {
      return text;
    }
    const failed = time.kind === "failed";
    return (
      <>
        {failed && "시간을 못 받았어요 "}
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

  const gap: RouteTravel["gap"] = (at, label) => {
    const leg = at === "end" ? segments.end : segments.legs[at];
    if (!leg) {
      return [];
    }
    const written = manualOf(manual, leg);
    return [
      written === null && leg.points !== null && asked && store.askable && (
        <Fragment key="kakao">{kakaoGap(leg.points, label)}</Fragment>
      ),
      (written !== null || onManual !== null) && (
        <LegTimeEdit
          // 순서가 바뀌어 다른 구간이 되면 쓰던 초안을 버린다. 엉뚱한 구간에 쓰지 않는다.
          key={legTimeKey(leg.fromId, leg.toId)}
          label={label}
          value={written}
          onCommit={onManual && ((value) => onManual(leg, value))}
        />
      ),
    ].filter((part) => part !== false && part !== null);
  };

  const kakaoUsed = times.some((time) => time.kind === "ok");
  return (
    <>
      {children({
        gap,
        timeOf,
        total:
          seconds !== null && seconds > 0
            ? `이동 ${kakaoUsed ? "약 " : ""}${formatDuration(seconds)}`
            : null,
      })}
      {store.askable &&
        asking.some((leg) => legTime(state, leg).kind !== "same") && (
          <div className="travel-bar">
            <ModeButtons state={state} store={store} />
            {is("loading") ? (
              <span className="faint">찾는 중</span>
            ) : (
              is("unknown", "failed") && (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => store.request(asking)}
                >
                  이동 시간 보기
                </button>
              )
            )}
          </div>
        )}
      <Notice state={state} />
      {kakaoUsed && <p className="travel-source">{TRAVEL_TIME_ATTRIBUTION}</p>}
      <p className="visually-hidden" role="status">
        {asked && doneText(kakaoTimes, seconds)}
      </p>
    </>
  );
}

/** 부르기가 끝나면 한 번 읽어 줄 글. 구간마다 읽지 않는다 */
function doneText(
  times: readonly ResolvedLegTime[],
  seconds: number | null,
): string {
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

/**
 * 오늘 모드의 다음 장소까지 가는 시간. 카카오에는 이 구간 하나만 묻는다(결정 0049).
 * 사람이 적은 시간이 있으면 그것을 보여 주고 묻지 않는다(결정 0104). 여기서도 적고 고친다.
 */
export function NextTravel({
  store,
  leg,
  label,
  manual,
  onManual,
}: {
  store: TravelTimeStore;
  leg: PlanLeg;
  /** 가는 곳의 이름 */
  label: string;
  manual: ManualLegTimes;
  onManual: WriteLegTime | null;
}) {
  const written = manualOf(manual, leg);
  const asking = kakaoLegs([leg], manual);
  const state = useTravelTimes(store, asking);
  const points = asking[0] ?? null;
  const time = points && legTime(state, points);
  const failed = time?.kind === "failed";
  const showKakao = store.askable && time !== null && time.kind !== "same";
  const edit = (written !== null || onManual !== null) && (
    <LegTimeEdit
      key={legTimeKey(leg.fromId, leg.toId)}
      label={label}
      value={written}
      onCommit={onManual && ((value) => onManual(leg, value))}
    />
  );
  if (!showKakao && !edit) {
    return null;
  }
  // 카카오 부분이 생기고 없어져도 적기 칸은 같은 자리(마지막 줄)에 둔다.
  // 자리가 바뀌면 칸이 새로 만들어져, 남이 같은 구간을 적거나 지울 때 쓰던 초안과 초점이 사라진다.
  return (
    <div className="travel-next">
      {showKakao && (
        <div className="travel-bar">
          <ModeButtons state={state} store={store} />
          {(failed || time.kind === "unknown") && (
            <button
              type="button"
              className="btn"
              onClick={() => store.request(asking)}
            >
              {failed ? "다시" : "이동 시간 보기"}
            </button>
          )}
          <strong role="status">{legTimeText(state.mode, time)}</strong>
        </div>
      )}
      {showKakao && failed && (
        <p className="travel-notice" role="status">
          이동 시간을 받지 못했어요.
        </p>
      )}
      {showKakao && <Notice state={state} />}
      {showKakao && time.kind === "ok" && (
        <p className="travel-source">{TRAVEL_TIME_ATTRIBUTION}</p>
      )}
      {edit && <div className="travel-manual-line">{edit}</div>}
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
