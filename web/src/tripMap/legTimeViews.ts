// 구간마다 어떤 이동 시간을 쓸지 정한다(결정 0050, 0104). React 없이 계산만 한다.
// 사람이 적은 값이 카카오 값보다 앞선다. 적은 구간은 카카오에 물어보지 않는다.
import { legTimeKey } from "../collab/legTimes";
import type {
  ManualLegTime,
  ResolvedLegTime,
  TravelLeg,
} from "../trip/travelTime";
import type { PlanLeg } from "./routeViews";
import { legTime, type TravelTimes } from "./travelTimeStore";

/** 문서에서 읽은 사람이 적은 구간 시간. 키는 `legTimeKey`다 */
export type ManualLegTimes = ReadonlyMap<string, ManualLegTime>;

const UNKNOWN: ResolvedLegTime = { kind: "unknown" };

/** 그 구간에 사람이 적은 시간. 없으면 null이다 */
export function manualOf(
  manual: ManualLegTimes,
  { fromId, toId }: PlanLeg,
): ManualLegTime | null {
  return manual.get(legTimeKey(fromId, toId)) ?? null;
}

/** 그 구간의 시간. 사람이 적은 값, 화면 메모리의 카카오 값 차례로 본다. 둘 다 없으면 모르는 구간이다 */
export function resolveLegTime(
  manual: ManualLegTimes,
  kakao: Pick<TravelTimes, "mode" | "times"> | null,
  leg: PlanLeg,
): ResolvedLegTime {
  const written = manualOf(manual, leg);
  if (written !== null) {
    return { kind: "manual", ...written };
  }
  return kakao !== null && leg.points !== null
    ? legTime(kakao, leg.points)
    : UNKNOWN;
}

/** 카카오에 물어볼 구간. 사람이 적었거나 위치를 모르는 구간은 뺀다. 순서는 받은 차례다 */
export function kakaoLegs(
  legs: readonly (PlanLeg | null)[],
  manual: ManualLegTimes,
): TravelLeg[] {
  return legs.flatMap((leg) =>
    leg !== null && leg.points !== null && manualOf(manual, leg) === null
      ? [leg.points]
      : [],
  );
}
