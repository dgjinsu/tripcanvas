// 선 뷰 모델을 받아 지도 어댑터의 addLine으로 그린다. 동선 연결선에 쓴다.
// 문서도 접속 상태도 쓰지 않는다. 받은 값대로 그리기만 한다.
import {
  sameLatLng,
  type LatLng,
  type LineHandle,
  type LineStyle,
  type MapView,
} from "./mapView";

export interface LineView {
  id: string;
  path: LatLng[];
  style: LineStyle;
}

export interface LineLayer {
  update(lines: readonly LineView[]): void;
  destroy(): void;
}

function samePath(a: readonly LatLng[], b: readonly LatLng[]): boolean {
  return a.length === b.length && a.every((p, i) => sameLatLng(p, b[i]!));
}

function sameStyle(a: LineStyle, b: LineStyle): boolean {
  return a.color === b.color && a.width === b.width && a.opacity === b.opacity;
}

/** 바뀐 선만 고친다. 점이 둘보다 적은 선은 그리지 않는다 */
export function createLineLayer(map: MapView): LineLayer {
  const drawn = new Map<string, { view: LineView; handle: LineHandle }>();

  return {
    update(lines) {
      const next = new Map(
        lines.filter((line) => line.path.length >= 2).map((l) => [l.id, l]),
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
          drawn.set(id, { view, handle: map.addLine(view.path, view.style) });
          continue;
        }
        if (!samePath(entry.view.path, view.path)) {
          entry.handle.setPath(view.path);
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
