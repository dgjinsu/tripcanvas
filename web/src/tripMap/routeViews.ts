// 동선 연결선과 구간 거리를 만든다. React와 지도 없이 계산만 한다.
// 위치를 모르는 핀은 건너뛴다. 카카오 핀의 위치는 화면 메모리에서 찾은 값만 쓴다(docs/realtime.md).
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import { routeLegs, type RouteLegs } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { LineStyle } from "../map/mapView";
import type { LineView } from "../map/mapLines";
import type { RemoteDrag } from "../presence/awareness";
import { dayColor } from "../trip/dayColors";
import { pinPosition, type PlaceLookup } from "./pinViews";

/** 고른 Day의 선. 다른 Day는 흐리게 그린다(design-rules.md의 '핀') */
const FOCUSED: Omit<LineStyle, "color"> = { width: 4, opacity: 1 };
const FADED: Omit<LineStyle, "color"> = { width: 3, opacity: 0.3 };
/** Day를 고르지 않았을 때(후보 탭) */
const PLAIN: Omit<LineStyle, "color"> = { width: 3, opacity: 0.8 };

/** 연결선과 거리에 쓰는 위치. 남이 끄는 직접 핀은 핀처럼 끄는 위치를 쓴다 */
function positionsOf(
  ids: readonly string[],
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  drags: ReadonlyMap<string, RemoteDrag> = new Map(),
): (LatLng | null)[] {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  return ids.map((id) => {
    const pin = byId.get(id);
    if (!pin) {
      return null;
    }
    const drag = pin.kind === "dropped" ? drags.get(pin.id) : undefined;
    return drag?.position ?? pinPosition(pin, places);
  });
}

/**
 * Day마다 순서대로 핀을 잇는 선. 위치를 모르는 핀은 건너뛰고 앞뒤를 잇는다.
 * `focusDay`가 있으면 그 Day는 진하게, 다른 Day는 흐리게 그린다.
 */
export function buildRouteLines({
  route,
  pins,
  places,
  drags,
  focusDay,
}: {
  route: Route;
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  drags?: ReadonlyMap<string, RemoteDrag>;
  focusDay: number | null;
}): LineView[] {
  const lines: LineView[] = [];
  for (const [day, ids] of route.days) {
    const path = positionsOf(ids, pins, places, drags).filter(
      (p): p is LatLng => p !== null,
    );
    if (path.length < 2) {
      continue;
    }
    const look = focusDay === null ? PLAIN : focusDay === day ? FOCUSED : FADED;
    lines.push({
      id: `day-${day}`,
      path,
      style: { color: dayColor(day), ...look },
    });
  }
  // 고른 Day의 선을 맨 나중에 그려 위에 오게 한다.
  return lines.sort(
    (a, b) =>
      Number(a.id === `day-${focusDay}`) - Number(b.id === `day-${focusDay}`),
  );
}

/** 한 Day의 구간 거리와 합. 줄 순서는 `ids`를 따른다 */
export function dayLegs(
  ids: readonly string[],
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): RouteLegs {
  return routeLegs(positionsOf(ids, pins, places));
}
