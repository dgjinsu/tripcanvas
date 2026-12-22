// 구간 이동 시간의 계산과 글(결정 0050, 0104). React와 API 호출 없이 계산만 한다.
import type { TravelMode, TravelTime } from "../api/endpoints";
import type { LatLng } from "../geo/latLng";
import { formatMinutes } from "./schedule";

/** 이동 시간을 물어볼 구간. 방향이 다르면 다른 구간이다 */
export interface TravelLeg {
  from: LatLng;
  to: LatLng;
}

/** 구간 하나의 이동 시간 */
export type LegTime =
  /** 아직 물어보지 않았다 */
  | { kind: "unknown" }
  /** 차례를 기다리거나 답을 기다린다 */
  | { kind: "loading" }
  | { kind: "ok"; seconds: number }
  /** 두 자리가 같은 곳이다. 0분으로 센다 */
  | { kind: "same" }
  /** 길이 없거나 걷기에 너무 멀다 */
  | { kind: "none" }
  | { kind: "failed" };

/** 사람이 적는 이동 수단(결정 0104). 카카오로 부르는 두 종류에 차와 택시를 더했다 */
export type ManualMode = TravelMode | "car" | "taxi";

export const MANUAL_MODES: readonly ManualMode[] = [
  "walk",
  "transit",
  "car",
  "taxi",
];

/** 사람이 적은 구간 시간. 문서에 있어서 모두에게 같다. 수단을 고르지 않았으면 `mode`가 null이다 */
export interface ManualLegTime {
  minutes: number;
  mode: ManualMode | null;
}

/** 화면이 그 구간에 쓰는 시간. 사람이 적은 값이 카카오 값보다 앞선다 */
export type ResolvedLegTime = LegTime | ({ kind: "manual" } & ManualLegTime);

export const TRAVEL_MODES: readonly TravelMode[] = ["transit", "walk"];

export const TRAVEL_MODE_LABELS: Readonly<Record<ManualMode, string>> = {
  transit: "대중교통",
  walk: "걷기",
  car: "차",
  taxi: "택시",
};

/** 이동 시간을 보여 주는 자리마다 적는 출처 */
export const TRAVEL_TIME_ATTRIBUTION = "이동 시간: 카카오맵";

/** 걷기는 이보다 오래 걸리면 경로가 없는 것으로 본다 */
const WALK_LIMIT_SECONDS = 2 * 3600;

const pointKey = ({ lat, lng }: LatLng) => `${lat},${lng}`;

/** 구간의 열쇠. 핀 id가 아니라 두 자리로 짓는다. 핀을 옮기면 모르는 구간이 된다 */
export function legKey({ from, to }: TravelLeg): string {
  return `${pointKey(from)}>${pointKey(to)}`;
}

/** 두 자리의 좌표가 똑같은지. 서버에 물어보지 않아도 같은 곳이다 */
export function isSamePoint({ from, to }: TravelLeg): boolean {
  return from.lat === to.lat && from.lng === to.lng;
}

/** 서버의 답을 화면이 쓰는 모양으로 바꾼다 */
export function toLegTime(mode: TravelMode, answer: TravelTime): LegTime {
  switch (answer.status) {
    case "OK":
      if (answer.seconds === null) {
        return { kind: "failed" };
      }
      return mode === "walk" && answer.seconds > WALK_LIMIT_SECONDS
        ? { kind: "none" }
        : { kind: "ok", seconds: answer.seconds };
    case "SAME_PLACE":
      return { kind: "same" };
    case "NO_ROUTE":
      return { kind: "none" };
    default:
      return { kind: "failed" };
  }
}

/** "16분", "1시간 5분". 1분이 안 되면 1분이다 */
export function formatDuration(seconds: number): string {
  const total = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  return [hours > 0 && `${hours}시간`, minutes > 0 && `${minutes}분`]
    .filter(Boolean)
    .join(" ");
}

/** 사람이 적은 시간의 글. "택시 20분", 수단이 없으면 "이동 20분" */
export function manualLegText({ minutes, mode }: ManualLegTime): string {
  return `${mode === null ? "이동" : TRAVEL_MODE_LABELS[mode]} ${formatMinutes(minutes)}`;
}

/** 구간 옆에 붙이는 글. 아직 모르거나 실패한 구간은 화면이 단추를 그리므로 null이다 */
export function legTimeText(
  mode: TravelMode,
  time: ResolvedLegTime,
): string | null {
  const label = TRAVEL_MODE_LABELS[mode];
  switch (time.kind) {
    case "manual":
      return manualLegText(time);
    case "ok":
      return `${label} ${formatDuration(time.seconds)}`;
    case "same":
      return "같은 곳";
    case "none":
      return `${label} 경로 없음`;
    case "loading":
      return "찾는 중";
    default:
      return null;
  }
}

/** 구간 시간의 합(초). 하나라도 모르거나 경로가 없으면 null이다. 구간이 없어도 null이다 */
export function totalSeconds(times: readonly ResolvedLegTime[]): number | null {
  let total = 0;
  for (const time of times) {
    if (time.kind === "ok") {
      total += time.seconds;
    } else if (time.kind === "manual") {
      total += time.minutes * 60;
    } else if (time.kind !== "same") {
      return null;
    }
  }
  return times.length > 0 ? total : null;
}
