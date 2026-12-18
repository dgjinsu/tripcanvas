// 화면에서 겹치는 후보 핀을 숫자 동그라미 하나로 묶는다(결정 0074). 지도 없이 계산만 한다.
// 화면 좌표는 부르는 쪽이 toPoint로 넘긴다. 같은 확대에서는 지도를 끌어도 핀 사이 거리가 같아서 묶음도 같다.
// 묶음의 자리는 카카오 좌표에서 나온 값이다. 그리는 데만 쓰고 문서나 접속 상태로 보내지 않는다(결정 0007, 0048).
import type { LatLng, Point } from "./mapView";
import type { PinView } from "./pinView";

/** 화면에서 이만큼 가까운 핀을 묶는다(px). 핀 동그라미(28px)가 서로 덮이는 거리다 */
export const CLUSTER_RADIUS_PX = 32;

/**
 * 이 레벨보다 크게 확대하면 묶지 않는다. 카카오 레벨은 작을수록 크게 확대한 것이다.
 * 같은 자리의 핀은 아무리 확대해도 떨어지지 않는다. 묶음을 눌러 가장 크게 확대하면 묶음이 풀려야 한다.
 */
export const CLUSTER_MIN_LEVEL = 3;

export const CLUSTER_PREFIX = "cluster:";

export interface PinCluster {
  /** 맨 먼저 묶인 핀의 id로 만든다. 같은 핀이 먼저 묶이면 같은 id다 */
  id: string;
  /** 묶인 핀 id. 핀 목록의 순서다 */
  ids: readonly string[];
  /** 묶인 핀의 위치. 누르면 이 자리가 모두 보이게 맞춘다 */
  positions: readonly LatLng[];
  /** 숫자 동그라미를 놓을 자리. 묶인 핀 위치의 평균이다 */
  position: LatLng;
}

export interface ClusteredPins {
  /** 묶이지 않아 그대로 그릴 핀. 받은 순서다 */
  pins: readonly PinView[];
  clusters: readonly PinCluster[];
}

/** 이 레벨에서 묶는지 */
export function clustersAt(level: number): boolean {
  return level >= CLUSTER_MIN_LEVEL;
}

interface Seed {
  point: Point;
  members: PinView[];
}

/**
 * clusterable인 핀을 화면 거리로 묶는다. 둘 이상 모인 것만 묶음이 된다.
 * 핀 목록 순서대로 보며, 반지름 안에 먼저 자리 잡은 묶음이 있으면 가장 가까운 묶음에 넣는다.
 * 칸 크기가 반지름인 격자로 이웃 칸만 보므로 핀 300개도 빨리 끝난다.
 */
export function clusterPins(
  pins: readonly PinView[],
  toPoint: (latlng: LatLng) => Point,
  radius: number = CLUSTER_RADIUS_PX,
): ClusteredPins {
  const grid = new Map<string, Seed[]>();
  const seeds: Seed[] = [];
  const seedOf = new Map<string, Seed>();
  const cellKey = (cx: number, cy: number) => `${cx},${cy}`;

  for (const pin of pins) {
    if (!pin.clusterable) {
      continue;
    }
    const point = toPoint(pin.position);
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
      continue;
    }
    const cx = Math.floor(point.x / radius);
    const cy = Math.floor(point.y / radius);
    let nearest: Seed | null = null;
    let nearestDistance = radius;
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (const seed of grid.get(cellKey(cx + dx, cy + dy)) ?? []) {
          const distance = Math.hypot(
            seed.point.x - point.x,
            seed.point.y - point.y,
          );
          if (distance <= nearestDistance) {
            nearest = seed;
            nearestDistance = distance;
          }
        }
      }
    }
    if (nearest) {
      nearest.members.push(pin);
      seedOf.set(pin.id, nearest);
      continue;
    }
    const seed: Seed = { point, members: [pin] };
    seeds.push(seed);
    seedOf.set(pin.id, seed);
    const key = cellKey(cx, cy);
    grid.set(key, [...(grid.get(key) ?? []), seed]);
  }

  const clusters: PinCluster[] = [];
  for (const { members } of seeds) {
    const [first] = members;
    if (!first || members.length < 2) {
      continue;
    }
    const positions = members.map((pin) => pin.position);
    clusters.push({
      id: `${CLUSTER_PREFIX}${first.id}`,
      ids: members.map((pin) => pin.id),
      positions,
      position: {
        lat: positions.reduce((sum, p) => sum + p.lat, 0) / positions.length,
        lng: positions.reduce((sum, p) => sum + p.lng, 0) / positions.length,
      },
    });
  }
  if (clusters.length === 0) {
    return { pins, clusters };
  }
  const hidden = (pin: PinView) =>
    (seedOf.get(pin.id)?.members.length ?? 0) > 1;
  return { pins: pins.filter((pin) => !hidden(pin)), clusters };
}

/** 두 묶음이 같은 핀을 같은 자리에 묶었는지 */
export function sameCluster(a: PinCluster, b: PinCluster): boolean {
  return (
    a.id === b.id &&
    a.ids.length === b.ids.length &&
    a.ids.every((id, i) => id === b.ids[i]) &&
    a.position.lat === b.position.lat &&
    a.position.lng === b.position.lng
  );
}

/** 묶음 목록이 그대로인지. 같으면 마커를 고치지 않는다 */
export function sameClusters(
  a: readonly PinCluster[],
  b: readonly PinCluster[],
): boolean {
  return a.length === b.length && a.every((c, i) => sameCluster(c, b[i]!));
}
