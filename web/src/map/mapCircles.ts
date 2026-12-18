// 원 뷰 모델을 받아 지도 어댑터의 addCircle로 그린다. 숙소 반경에 쓴다.
// 문서도 접속 상태도 쓰지 않는다. 받은 값대로 그리기만 한다.
import {
  sameLatLng,
  type CircleHandle,
  type CircleStyle,
  type LatLng,
  type MapView,
} from "./mapView";

export interface CircleView {
  id: string;
  center: LatLng;
  /** 반지름(m) */
  radius: number;
  style: CircleStyle;
}

export interface CircleLayer {
  update(circles: readonly CircleView[]): void;
  destroy(): void;
}

function sameStyle(a: CircleStyle, b: CircleStyle): boolean {
  return (
    a.strokeColor === b.strokeColor &&
    a.strokeWidth === b.strokeWidth &&
    a.strokeOpacity === b.strokeOpacity &&
    a.fillColor === b.fillColor &&
    a.fillOpacity === b.fillOpacity
  );
}

/** 바뀐 원만 고친다. 반지름이 0 이하인 원은 그리지 않는다 */
export function createCircleLayer(map: MapView): CircleLayer {
  const drawn = new Map<string, { view: CircleView; handle: CircleHandle }>();

  return {
    update(circles) {
      const next = new Map(
        circles.filter((c) => c.radius > 0).map((c) => [c.id, c]),
      );
      for (const [id, entry] of drawn) {
        if (!next.has(id)) {
          entry.handle.remove();
          drawn.delete(id);
        }
      }
      for (const [id, view] of next) {
        const entry = drawn.get(id);
        if (!entry) {
          drawn.set(id, {
            view,
            handle: map.addCircle(view.center, view.radius, view.style),
          });
          continue;
        }
        if (!sameLatLng(entry.view.center, view.center)) {
          entry.handle.setCenter(view.center);
        }
        if (entry.view.radius !== view.radius) {
          entry.handle.setRadius(view.radius);
        }
        if (!sameStyle(entry.view.style, view.style)) {
          entry.handle.setStyle(view.style);
        }
        entry.view = view;
      }
    },
    destroy() {
      for (const entry of drawn.values()) {
        entry.handle.remove();
      }
      drawn.clear();
    },
  };
}
