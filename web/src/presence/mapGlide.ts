// 초당 10번 오는 가운데로 지도를 매 프레임 조금씩 옮긴다. 바로 옮기면 지도가 뚝뚝 끊겨 보인다.
import { sameLatLng } from "../geo/latLng";
import type { LatLng, MapView } from "../map/mapView";
import { followStep } from "./edge";

/** 받은 가운데를 따라가는 빠르기(ms). 값이 오는 간격과 같아야 속도가 고르다 */
export const GLIDE_TAU_MS = 100;

export interface MapGlide {
  /** 이 자리로 옮긴다. 확대가 다르거나 화면보다 멀면 바로 옮긴다 */
  to(center: LatLng, level: number): void;
  /** 그 자리에 멈춘다. 옮기던 중이었으면 true다 */
  cancel(): boolean;
}

export function createMapGlide(map: MapView): MapGlide {
  let target: LatLng | null = null;
  let shown: LatLng | null = null;
  let level = 0;
  let frame: number | null = null;
  let lastTime: number | null = null;

  const cancel = () => {
    const gliding = frame !== null;
    if (frame !== null) {
      window.cancelAnimationFrame(frame);
    }
    frame = null;
    target = null;
    shown = null;
    lastTime = null;
    return gliding;
  };

  const step = (time: number) => {
    frame = null;
    if (!target || !shown) {
      return;
    }
    const dt = lastTime === null ? 16 : time - lastTime;
    lastTime = time;
    shown = followStep(shown, target, dt, GLIDE_TAU_MS);
    const arrived = sameLatLng(shown, target);
    const next = shown;
    if (arrived) {
      cancel();
    } else {
      frame = window.requestAnimationFrame(step);
    }
    map.setView(next, level);
  };

  const isNear = (from: LatLng, to: LatLng) => {
    const a = map.toPoint(from);
    const b = map.toPoint(to);
    const { clientWidth, clientHeight } = map.container;
    return (
      Math.hypot(a.x - b.x, a.y - b.y) < Math.max(clientWidth, clientHeight)
    );
  };

  return {
    to(center, nextLevel) {
      const view = map.getView();
      if (view.level !== nextLevel || !isNear(view.center, center)) {
        cancel();
        map.setView(center, nextLevel);
        return;
      }
      target = center;
      level = nextLevel;
      shown ??= view.center;
      frame ??= window.requestAnimationFrame(step);
    },
    cancel,
  };
}
