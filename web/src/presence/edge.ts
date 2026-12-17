// 받은 커서를 화면에 놓는 계산. 화면 밖 커서는 가장자리에 이름표와 화살표로 붙인다(결정 0011).
import type { LatLng, Point } from "../map/mapView";

export interface Size {
  width: number;
  height: number;
}

export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * 가장자리 커서를 지도 테두리에서 띄우는 거리(px).
 * 아래는 가운데 툴바(아래 여백 24 + 높이 52) 위에 붙인다. 이름표는 누를 수 있어 겹치면 단추를 가로챈다.
 * 카카오 로고와 저작권 표시도 가리지 않는다. 휴대폰은 mobileSheet.ts의 mobileEdgeInsets를 쓴다.
 */
export const EDGE_INSETS: EdgeInsets = {
  top: 18,
  right: 18,
  bottom: 94,
  left: 18,
};

export type CursorPlacement =
  | { inside: true; x: number; y: number }
  /** angle은 가장자리 자리에서 실제 위치를 향한 각도(라디안). 0이 오른쪽, π/2가 아래다 */
  | { inside: false; x: number; y: number; angle: number };

function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    return (min + max) / 2;
  }
  return Math.min(Math.max(value, min), max);
}

/** 지도 상자 안 좌표 point를 그릴 자리로 바꾼다. 상자 밖이면 가장자리 안쪽으로 당긴다 */
export function placeCursor(
  point: Point,
  size: Size,
  insets: EdgeInsets = EDGE_INSETS,
): CursorPlacement {
  const inside =
    point.x >= 0 &&
    point.x <= size.width &&
    point.y >= 0 &&
    point.y <= size.height;
  if (inside) {
    return { inside: true, x: point.x, y: point.y };
  }
  const x = clamp(point.x, insets.left, size.width - insets.right);
  const y = clamp(point.y, insets.top, size.height - insets.bottom);
  return {
    inside: false,
    x,
    y,
    angle: Math.atan2(point.y - y, point.x - x),
  };
}

export interface EdgeLabelOffset {
  /** 화살표 자리에서 이름표 기준점까지(px) */
  x: number;
  y: number;
  /** 이름표를 기준점에 맞추는 비율. 0이면 왼쪽(위), -0.5면 가운데, -1이면 오른쪽(아래)이 기준점에 온다 */
  alignX: 0 | -0.5 | -1;
  alignY: 0 | -0.5 | -1;
}

/** cos 45°보다 조금 작다. 대각선이면 두 방향 모두 비켜 놓는다 */
const SIDE_THRESHOLD = 0.38;

/**
 * 가장자리 이름표 자리. 화살표가 가리키는 반대쪽(화면 안쪽)에 둔다.
 * 오른쪽 가장자리면 이름표 오른쪽 끝을 화살표 왼쪽에 맞춰 화면 밖으로 나가지 않게 한다.
 */
export function edgeLabelOffset(angle: number, gap = 14): EdgeLabelOffset {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const align = (v: number): 0 | -0.5 | -1 =>
    v > SIDE_THRESHOLD ? -1 : v < -SIDE_THRESHOLD ? 0 : -0.5;
  return {
    x: -cos * gap,
    y: -sin * gap,
    alignX: align(cos),
    alignY: align(sin),
  };
}

/** 부드럽게 따라가는 정도(ms). 작을수록 빨리 붙는다. M1 데모 값이다 */
export const FOLLOW_TAU_MS = 45;
/** 이보다 가까우면 목표에 붙인다(도). 약 1cm다 */
const SNAP_DEGREES = 1e-7;

/**
 * 보이는 위치를 받은 위치 쪽으로 dtMs만큼 옮긴다. 위도·경도 공간에서 움직인다.
 * 화면 좌표로 섞으면 지도가 움직이는 동안 커서가 장소에서 미끄러진다.
 */
export function followStep(
  shown: LatLng,
  target: LatLng,
  dtMs: number,
  tauMs: number = FOLLOW_TAU_MS,
): LatLng {
  const k = tauMs <= 0 ? 1 : 1 - Math.exp(-Math.max(dtMs, 0) / tauMs);
  const next = {
    lat: shown.lat + (target.lat - shown.lat) * k,
    lng: shown.lng + (target.lng - shown.lng) * k,
  };
  const close =
    Math.abs(next.lat - target.lat) < SNAP_DEGREES &&
    Math.abs(next.lng - target.lng) < SNAP_DEGREES;
  return close ? { lat: target.lat, lng: target.lng } : next;
}
