// 보드 보기(F-07, 시안 W41-Board)의 계산. React와 지도 없이 계산만 한다(결정 0038).
// 놓은 자리를 문서에 쓰는 일은 부르는 쪽이 collab/route.ts의 함수로 한다.
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import { neighborsAt, type Neighbors, type RouteDropTarget } from "./routeDrag";

/** 보드에서 놓은 결과. 쓸 것이 없으면 null이다 */
export type BoardDrop =
  /** 그 Day의 두 이웃 사이에 놓는다. 후보면 확정까지 한다. `index`는 새 자리(0부터)다 */
  | ({ kind: "place"; day: number; index: number } & Neighbors)
  /** Day만 뺀다. 확정은 그대로다 */
  | { kind: "clearDay" }
  | null;

/**
 * 끄는 카드를 Day 칸에 놓으면 생기는 일. `fromCandidate`는 끌기를 시작할 때 후보였는지다.
 *
 * - 확정 장소면 옮긴다. 끄는 사이 남이 후보를 확정했어도 옮기기만 한다.
 * - 후보면 확정한다. 단 확정 장소로 끌기 시작했는데 그사이 남이 확정을 되돌렸으면 놓을 수 없다(null).
 *   끄는 사람은 옮기려 했지 다시 확정하려 한 것이 아니다.
 * - 그사이 지워졌거나 숙소로 바뀌었으면 놓을 수 없다.
 * - 그사이 남이 그 장소로 자리를 정했으면 놓을 수 없다(결정 0062). 이미 동선에 있어서 확정하면 두 번 나온다.
 */
export function dropEffect(
  pin: Pin | undefined,
  fromCandidate: boolean,
): "confirm" | "move" | null {
  if (pin === undefined || pin.category === "lodging") {
    return null;
  }
  if (pin.confirmed !== undefined) {
    return "move";
  }
  return fromCandidate && pin.takenBy === undefined ? "confirm" : null;
}

/** 그 Day의 맨 뒤 */
function placeAtEnd(route: Route, pinId: string, day: number): BoardDrop {
  const list = (route.days.get(day) ?? []).filter((id) => id !== pinId);
  return {
    kind: "place",
    day,
    index: list.length,
    ...neighborsAt(list, pinId, list.length),
  };
}

/**
 * 놓은 자리에서 할 일. `route`는 놓을 때의 동선이다.
 *
 * 후보 칸은 지금 Day가 있는 장소만 받는다. 후보와 Day가 없는 확정 장소는 이미 그 칸에 있다.
 * 기간 밖 Day의 항목이 남은 장소도 화면에서는 Day가 없다. 여기서 거르지 않으면 제자리에 놓기만 해도
 * 그 항목이 지워져 기간을 다시 늘려도 돌아오지 않는다(결정 0021).
 */
export function boardDrop(
  route: Route,
  pinId: string,
  target: RouteDropTarget,
): BoardDrop {
  if (target.kind === "unscheduled") {
    return route.dayOf.has(pinId) ? { kind: "clearDay" } : null;
  }
  if (target.kind === "day") {
    return placeAtEnd(route, pinId, target.day);
  }
  const list = (route.days.get(target.day) ?? []).filter((id) => id !== pinId);
  const index = Math.max(0, Math.min(target.index, list.length));
  return {
    kind: "place",
    day: target.day,
    index,
    ...neighborsAt(list, pinId, index),
  };
}

/**
 * 키보드로 옆 칸으로 옮긴다. 칸은 후보, Day 1, Day 2… 순서다. 새 칸의 맨 뒤로 간다.
 * 첫 칸에서 왼쪽, 마지막 칸에서 오른쪽은 null이다.
 */
export function sideStep(
  route: Route,
  pinId: string,
  dayCount: number,
  delta: -1 | 1,
): BoardDrop {
  const next = (route.dayOf.get(pinId) ?? 0) + delta;
  if (next < 0 || next > dayCount) {
    return null;
  }
  return next === 0 ? { kind: "clearDay" } : placeAtEnd(route, pinId, next);
}

/** 옮긴 뒤 화면 읽기 프로그램에 알리는 말 */
export function dropMessage(
  label: string,
  drop: NonNullable<BoardDrop>,
  confirms: boolean,
): string {
  if (drop.kind === "clearDay") {
    return `${label}: Day를 뺐어요. 확정은 그대로예요.`;
  }
  const place = `Day ${drop.day}의 ${drop.index + 1}번째`;
  return confirms
    ? `${label}: ${place}로 확정했어요.`
    : `${label}: ${place}로 옮겼어요.`;
}

/** 놓을 자리에 띄우는 말 */
export function dropHint(
  day: number,
  index: number,
  confirms: boolean,
): string {
  return confirms
    ? `여기에 놓으면 Day ${day}의 ${index + 1}번째로 확정돼요`
    : `여기에 놓으면 ${index + 1}번째가 돼요`;
}

/** 가장자리에서 이만큼 안쪽이면 민다(px) */
const EDGE_ZONE = 64;
/** 한 프레임에 미는 가장 큰 거리(px) */
const EDGE_STEP = 18;

/**
 * 끄는 포인터가 스크롤 상자의 가장자리에 있을 때 한 프레임에 밀 거리. 앞쪽이면 음수, 가운데면 0이다.
 * 가장자리에 가까울수록 빠르다. 상자를 벗어나면 밀지 않는다.
 */
export function edgeScroll(at: number, start: number, end: number): number {
  if (at < start || at > end) {
    return 0;
  }
  const zone = Math.min(EDGE_ZONE, (end - start) / 4);
  if (at < start + zone) {
    return -Math.ceil(((start + zone - at) / zone) * EDGE_STEP);
  }
  if (at > end - zone) {
    return Math.ceil(((at - (end - zone)) / zone) * EDGE_STEP);
  }
  return 0;
}
