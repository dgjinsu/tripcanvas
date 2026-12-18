// MapView의 카카오 구현. 카카오 SDK를 부르는 곳은 여기와 loadKakaoSdk.ts뿐이다(결정 0004).
import { attachLongPress } from "./attachLongPress";
import { loadKakaoSdk } from "./loadKakaoSdk";
import {
  INITIAL_VIEW,
  MARKER_ATTRIBUTE,
  type CircleStyle,
  type LatLng,
  type MapLoader,
  type MapView,
  type MapViewState,
} from "./mapView";

/** 안드로이드는 길게 누르면 contextmenu도 낸다. 길게 누르기 바로 뒤의 우클릭은 같은 동작으로 본다 */
const CONTEXT_MENU_DEDUPE_MS = 800;
const DEFAULT_FIT_PADDING = 48;

/** 핀은 지도 타일 위, 다른 오버레이와 같은 층에 둔다 */
const MARKER_Z_INDEX = 3;
/** 선은 핀 아래에 둔다 */
const LINE_Z_INDEX = 1;
/** 원은 선 아래에 둔다 */
const CIRCLE_Z_INDEX = 0;

const toKakao = (latlng: LatLng) =>
  new kakao.maps.LatLng(latlng.lat, latlng.lng);
const fromKakao = (latlng: kakao.maps.LatLng): LatLng => ({
  lat: latlng.getLat(),
  lng: latlng.getLng(),
});

const circleOptions = (style: CircleStyle) => ({
  strokeWeight: style.strokeWidth,
  strokeColor: style.strokeColor,
  strokeOpacity: style.strokeOpacity,
  fillColor: style.fillColor,
  fillOpacity: style.fillOpacity,
});

export function createKakaoMapView(
  container: HTMLElement,
  initial: MapViewState = INITIAL_VIEW,
): MapView {
  const map = new kakao.maps.Map(container, {
    center: toKakao(initial.center),
    level: initial.level,
  });
  const cleanups = new Set<() => void>();
  const track = (off: () => void) => {
    cleanups.add(off);
    return () => {
      off();
      cleanups.delete(off);
    };
  };

  const listen = (types: string[], handler: (...args: never[]) => void) => {
    for (const type of types) {
      kakao.maps.event.addListener(map, type, handler);
    }
    return track(() => {
      for (const type of types) {
        kakao.maps.event.removeListener(map, type, handler);
      }
    });
  };

  // 지도 상자 크기가 바뀌면 카카오에 알려야 타일과 좌표 변환이 맞는다.
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => map.relayout());
    observer.observe(container);
    track(() => observer.disconnect());
  }

  // 우클릭과 길게 누르기는 우리 메뉴를 띄운다. 브라우저 메뉴는 막는다.
  const preventMenu = (event: Event) => event.preventDefault();
  container.addEventListener("contextmenu", preventMenu);
  track(() => container.removeEventListener("contextmenu", preventMenu));

  const toLatLng: MapView["toLatLng"] = ({ x, y }) =>
    fromKakao(
      map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(x, y)),
    );

  return {
    container,
    toLatLng,
    toPoint: (latlng) => {
      const point = map
        .getProjection()
        .containerPointFromCoords(toKakao(latlng));
      return { x: point.x, y: point.y };
    },
    getView: () => ({
      center: fromKakao(map.getCenter()),
      level: map.getLevel(),
    }),
    getCorners: () => {
      // 카카오맵은 돌아가지 않으므로 남서·북동 두 점으로 네 꼭짓점을 만든다.
      const bounds = map.getBounds();
      const sw = fromKakao(bounds.getSouthWest());
      const ne = fromKakao(bounds.getNorthEast());
      return [
        { lat: ne.lat, lng: sw.lng },
        ne,
        { lat: sw.lat, lng: ne.lng },
        sw,
      ];
    },
    panTo: (latlng) => map.panTo(toKakao(latlng)),
    setView: (center, level) => {
      map.setLevel(level);
      map.setCenter(toKakao(center));
    },
    fitBounds: (latlngs, padding = DEFAULT_FIT_PADDING) => {
      const [first] = latlngs;
      if (!first) {
        return;
      }
      const { top, right, bottom, left } =
        typeof padding === "number"
          ? { top: padding, right: padding, bottom: padding, left: padding }
          : padding;
      if (latlngs.length === 1) {
        map.setCenter(toKakao(first));
        if (top !== bottom || left !== right) {
          const { clientWidth: width, clientHeight: height } = container;
          map.setCenter(
            toKakao(
              toLatLng({
                x: (width + right - left) / 2,
                y: (height + bottom - top) / 2,
              }),
            ),
          );
        }
        return;
      }
      const bounds = new kakao.maps.LatLngBounds();
      for (const latlng of latlngs) {
        bounds.extend(toKakao(latlng));
      }
      map.setBounds(bounds, top, right, bottom, left);
    },
    onViewChange: (callback) =>
      listen(["center_changed", "zoom_changed", "bounds_changed"], () =>
        callback(),
      ),
    onUserMove: (callback) => {
      // 카카오의 확대 이벤트는 앱이 setLevel을 불러도 온다. 사람의 확대는 입력으로 안다.
      const zoom = () => callback("zoom");
      const onDoubleClick = (event: Event) => {
        const target = event.target;
        if (
          !(target instanceof Element) ||
          !target.closest(`[${MARKER_ATTRIBUTE}]`)
        ) {
          zoom();
        }
      };
      const onTouch = (event: TouchEvent) => {
        if (event.touches.length > 1) {
          zoom();
        }
      };
      const input = { capture: true, passive: true };
      container.addEventListener("wheel", zoom, input);
      container.addEventListener("dblclick", onDoubleClick, input);
      container.addEventListener("touchstart", onTouch, input);
      const offInput = track(() => {
        container.removeEventListener("wheel", zoom, input);
        container.removeEventListener("dblclick", onDoubleClick, input);
        container.removeEventListener("touchstart", onTouch, input);
      });
      const offStart = listen(["dragstart"], () => callback("dragstart"));
      const offEnd = listen(["dragend"], () => callback("dragend"));
      return () => {
        offInput();
        offStart();
        offEnd();
      };
    },
    onIdle: (callback) => listen(["idle"], () => callback()),
    onContextMenu: (callback) => {
      let lastLongPress = -Infinity;
      const offRightClick = listen(
        ["rightclick"],
        (event: kakao.maps.MouseEvent) => {
          if (performance.now() - lastLongPress < CONTEXT_MENU_DEDUPE_MS) {
            return;
          }
          callback(fromKakao(event.latLng));
        },
      );
      const offLongPress = track(
        attachLongPress(container, (point) => {
          lastLongPress = performance.now();
          callback(toLatLng(point));
        }),
      );
      return () => {
        offRightClick();
        offLongPress();
      };
    },
    addMarker: (element, latlng) => {
      element.setAttribute(MARKER_ATTRIBUTE, "");
      const overlay = new kakao.maps.CustomOverlay({
        position: toKakao(latlng),
        content: element,
        map,
        // 요소의 왼쪽 위를 점에 둔다. 기준점은 요소가 CSS로 맞춘다.
        xAnchor: 0,
        yAnchor: 0,
        zIndex: MARKER_Z_INDEX,
        // 핀을 누를 때 지도 클릭·끌기가 함께 일어나지 않게 한다.
        clickable: true,
      });
      return {
        setPosition: (next) => overlay.setPosition(toKakao(next)),
        remove: () => overlay.setMap(null),
      };
    },
    addLine: (path, style) => {
      const polyline = new kakao.maps.Polyline({
        map,
        path: path.map(toKakao),
        strokeWeight: style.width,
        strokeColor: style.color,
        strokeOpacity: style.opacity,
        strokeStyle: "solid",
        zIndex: LINE_Z_INDEX,
      });
      return {
        setPath: (next) => polyline.setPath(next.map(toKakao)),
        setStyle: (next) =>
          polyline.setOptions({
            strokeWeight: next.width,
            strokeColor: next.color,
            strokeOpacity: next.opacity,
          }),
        remove: () => polyline.setMap(null),
      };
    },
    addCircle: (center, meters, style) => {
      // 원에는 이벤트를 달지 않는다. 그래야 원 안을 눌러도 지도의 우클릭과 끌기가 그대로다.
      const circle = new kakao.maps.Circle({
        map,
        center: toKakao(center),
        radius: meters,
        ...circleOptions(style),
        strokeStyle: "solid",
        zIndex: CIRCLE_Z_INDEX,
      });
      return {
        setCenter: (next) => circle.setPosition(toKakao(next)),
        setRadius: (next) => circle.setRadius(next),
        setStyle: (next) => circle.setOptions(circleOptions(next)),
        remove: () => circle.setMap(null),
      };
    },
    setDraggable: (enabled) => map.setDraggable(enabled),
    destroy: () => {
      for (const off of [...cleanups]) {
        off();
      }
      cleanups.clear();
    },
  };
}

/** MapCanvas의 기본 불러오기. SDK를 받은 뒤 지도를 만드는 함수를 돌려준다 */
export const loadKakaoMap: MapLoader = async () => {
  await loadKakaoSdk(import.meta.env.VITE_KAKAO_JS_KEY as string | undefined);
  return createKakaoMapView;
};
