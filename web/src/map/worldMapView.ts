// MapView의 해외 구현(결정 0087). MapLibre GL JS로 OpenFreeMap 지도를 그린다.
// MapLibre를 부르는 곳은 여기뿐이다. 국내 여행은 kakaoMapView.ts를 쓴다.
// 이 파일은 loadWorldMap.ts가 해외 여행을 열 때만 불러온다. 국내 여행의 첫 화면에 MapLibre가 실리지 않는다.
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type MapEventType,
  type MapMouseEvent,
} from "maplibre-gl";
import type { Feature, FeatureCollection } from "geojson";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { attachLongPress } from "./attachLongPress";
import {
  INITIAL_VIEW,
  MARKER_ATTRIBUTE,
  type CircleStyle,
  type LatLng,
  type LineStyle,
  type MapView,
  type MapViewState,
} from "./mapView";

/**
 * 지도 그림(스타일) 주소. 키가 없고 호출 한도가 없다. 출처 표시는 MapLibre가 스타일에서 읽어 붙인다.
 * 바꾸면 infra/nginx/nginx-start.sh의 CSP connect-src도 바꾼다.
 */
export const WORLD_MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/**
 * 어댑터의 레벨과 MapLibre 확대(zoom)의 합. 카카오 레벨 3이 확대 17쯤이다.
 * 화면 코드의 레벨 상수(검색 결과 확대, 묶음 기준)를 해외 지도에서도 그대로 쓴다.
 */
export const LEVEL_ZOOM_SUM = 20;
/** 이보다 크게 확대하지 않는다. 점 여러 개를 맞출 때도 이 확대까지만 간다 */
const MAX_ZOOM = 19;
const DEFAULT_FIT_PADDING = 48;
/** 안드로이드는 길게 누르면 contextmenu도 낸다. 길게 누르기 바로 뒤의 우클릭은 같은 동작으로 본다 */
const CONTEXT_MENU_DEDUPE_MS = 800;
/** 원을 그리는 꼭짓점 수 */
const CIRCLE_STEPS = 64;
const METERS_PER_DEGREE = 111_320;
/** 지도 글자는 한국어 이름이 있으면 그것을, 없으면 현지 이름을 쓴다 */
const KOREAN_LABEL = ["coalesce", ["get", "name:ko"], ["get", "name"]] as const;
/** 핀을 누를 때 지도로 넘기지 않는 이벤트. 지도 끌기, 두 번 눌러 확대, 우클릭 메뉴가 함께 일어나지 않게 한다 */
const MARKER_OWN_EVENTS = [
  "mousedown",
  "touchstart",
  "dblclick",
  "contextmenu",
];

setWorkerUrl(workerUrl);

export const zoomOf = (level: number) => LEVEL_ZOOM_SUM - level;
export const levelOf = (zoom: number) => LEVEL_ZOOM_SUM - zoom;

const toLngLat = (latlng: LatLng): [number, number] => [latlng.lng, latlng.lat];
const fromLngLat = (lngLat: { lng: number; lat: number }): LatLng => ({
  lat: lngLat.lat,
  lng: lngLat.lng,
});

/** 가운데에서 meters만큼 떨어진 점들로 원을 닫는다. 숙소 반경(수 km)에서는 평면으로 셈해도 맞다 */
export function circleRing(center: LatLng, meters: number): [number, number][] {
  const dLat = meters / METERS_PER_DEGREE;
  const dLng =
    meters /
    (METERS_PER_DEGREE *
      Math.max(Math.cos((center.lat * Math.PI) / 180), 1e-6));
  const ring: [number, number][] = [];
  for (let i = 0; i <= CIRCLE_STEPS; i += 1) {
    const angle = (2 * Math.PI * (i % CIRCLE_STEPS)) / CIRCLE_STEPS;
    ring.push([
      center.lng + dLng * Math.cos(angle),
      center.lat + dLat * Math.sin(angle),
    ]);
  }
  return ring;
}

/** GeoJSON 소스에 넣는 값 */
type SourceData = Feature | FeatureCollection;

function lineData(path: readonly LatLng[]): SourceData {
  // 점이 하나면 선이 아니다. 카카오처럼 아무것도 그리지 않는다.
  return path.length < 2
    ? { type: "FeatureCollection", features: [] }
    : {
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: path.map(toLngLat) },
      };
}

function circleData(center: LatLng, meters: number): SourceData {
  return {
    type: "Feature",
    properties: {},
    geometry: { type: "Polygon", coordinates: [circleRing(center, meters)] },
  };
}

const linePaint = (style: LineStyle) => ({
  "line-color": style.color,
  "line-width": style.width,
  "line-opacity": style.opacity,
});

const circleFillPaint = (style: CircleStyle) => ({
  "fill-color": style.fillColor,
  "fill-opacity": style.fillOpacity,
});

const circleLinePaint = (style: CircleStyle) => ({
  "line-color": style.strokeColor,
  "line-width": style.strokeWidth,
  "line-opacity": style.strokeOpacity,
});

export function createWorldMapView(
  container: HTMLElement,
  initial: MapViewState = INITIAL_VIEW,
): MapView {
  const map = new MapLibreMap({
    container,
    style: WORLD_MAP_STYLE,
    center: toLngLat(initial.center),
    zoom: zoomOf(initial.level),
    maxZoom: MAX_ZOOM,
    attributionControl: { compact: true },
    // 카카오 지도처럼 돌리거나 눕히지 않는다. 네 꼭짓점과 커서 자리가 남북으로 곧다.
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    maxPitch: 0,
    // 한 글자 단축키(결정 0057)와 겹치지 않게 지도는 키를 듣지 않는다.
    keyboard: false,
  });
  map.touchZoomRotate.disableRotation();

  const cleanups = new Set<() => void>();
  const track = (off: () => void) => {
    cleanups.add(off);
    return () => {
      off();
      cleanups.delete(off);
    };
  };
  const listen = <T extends keyof MapEventType>(
    type: T,
    handler: (event: MapEventType[T]) => void,
  ) => {
    map.on(type, handler);
    return track(() => map.off(type, handler));
  };
  /** 층의 색과 두께를 바꾼다 */
  const setPaint = (layer: string, paint: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(paint)) {
      map.setPaintProperty(layer, name as never, value as never);
    }
  };

  // 선과 원은 스타일을 다 받은 뒤에만 넣을 수 있다. 그 전에 부르면 기다렸다가 넣는다.
  let styleReady = false;
  const waiting: (() => void)[] = [];
  const whenReady = (run: () => void) => {
    if (styleReady) {
      run();
    } else {
      waiting.push(run);
    }
  };
  map.once("load", () => {
    styleReady = true;
    for (const run of waiting.splice(0)) {
      run();
    }
  });

  // 지도 글자를 한국어로 바꾼다. 이름을 쓰는 글자만 바꾼다. 번지나 도로 번호는 그대로 둔다.
  map.on("style.load", () => {
    for (const layer of map.getStyle().layers) {
      if (layer.type !== "symbol") {
        continue;
      }
      const field: unknown = map.getLayoutProperty(layer.id, "text-field");
      if (field !== undefined && JSON.stringify(field).includes("name")) {
        map.setLayoutProperty(layer.id, "text-field", KOREAN_LABEL as never);
      }
    }
  });

  /** 지도 위 선의 층 id. 아래에서 위 순서다. 원은 맨 아래 선보다 아래에 넣는다 */
  const lineLayers: string[] = [];
  let nextId = 0;

  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container);
    track(() => observer.disconnect());
  }

  // 우클릭과 길게 누르기는 우리 메뉴를 띄운다. 브라우저 메뉴는 막는다.
  const preventMenu = (event: Event) => event.preventDefault();
  container.addEventListener("contextmenu", preventMenu);
  track(() => container.removeEventListener("contextmenu", preventMenu));

  const toLatLng: MapView["toLatLng"] = ({ x, y }) =>
    fromLngLat(map.unproject([x, y]));

  return {
    container,
    toLatLng,
    toPoint: (latlng) => {
      const point = map.project(toLngLat(latlng));
      return { x: point.x, y: point.y };
    },
    getView: () => ({
      center: fromLngLat(map.getCenter()),
      level: levelOf(map.getZoom()),
    }),
    getCorners: () => {
      // 돌리지 않으므로 남서·북동 두 점으로 네 꼭짓점을 만든다.
      const bounds = map.getBounds();
      const sw = fromLngLat(bounds.getSouthWest());
      const ne = fromLngLat(bounds.getNorthEast());
      return [
        { lat: ne.lat, lng: sw.lng },
        ne,
        { lat: sw.lat, lng: ne.lng },
        sw,
      ];
    },
    panTo: (latlng) => map.panTo(toLngLat(latlng)),
    setView: (center, level) =>
      map.jumpTo({ center: toLngLat(center), zoom: zoomOf(level) }),
    fitBounds: (latlngs, padding = DEFAULT_FIT_PADDING) => {
      const [first] = latlngs;
      if (!first) {
        return;
      }
      const sides =
        typeof padding === "number"
          ? { top: padding, right: padding, bottom: padding, left: padding }
          : padding;
      if (latlngs.length === 1) {
        // 확대는 두고 그 점을 비우고 남은 자리의 가운데로 옮긴다. 카카오 구현과 같은 셈이다.
        const { top, right, bottom, left } = sides;
        map.jumpTo({ center: toLngLat(first) });
        if (top !== bottom || left !== right) {
          const { clientWidth: width, clientHeight: height } = container;
          map.jumpTo({
            center: toLngLat(
              toLatLng({
                x: (width + right - left) / 2,
                y: (height + bottom - top) / 2,
              }),
            ),
          });
        }
        return;
      }
      const bounds = new LngLatBounds();
      for (const latlng of latlngs) {
        bounds.extend(toLngLat(latlng));
      }
      map.fitBounds(bounds, {
        padding: sides,
        animate: false,
        maxZoom: MAX_ZOOM,
      });
    },
    onViewChange: (callback) => listen("move", () => callback()),
    onUserMove: (callback) => {
      // 사람의 확대는 입력으로 안다. 앱이 확대를 바꿀 때는 부르지 않는다.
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
      const offStart = listen("dragstart", () => callback("dragstart"));
      const offEnd = listen("dragend", () => callback("dragend"));
      return () => {
        offInput();
        offStart();
        offEnd();
      };
    },
    onIdle: (callback) => listen("moveend", () => callback()),
    onContextMenu: (callback) => {
      let lastLongPress = -Infinity;
      const offRightClick = listen("contextmenu", (event: MapMouseEvent) => {
        if (performance.now() - lastLongPress < CONTEXT_MENU_DEDUPE_MS) {
          return;
        }
        callback(fromLngLat(event.lngLat));
      });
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
      // MapLibre는 받은 요소의 transform으로 자리를 옮긴다. 요소가 CSS로 맞춘 기준점을 지키려고 한 겹 감싼다.
      const holder = document.createElement("div");
      holder.className = "world-marker";
      holder.append(element);
      for (const type of MARKER_OWN_EVENTS) {
        holder.addEventListener(type, (event) => {
          event.stopPropagation();
          if (type === "contextmenu") {
            event.preventDefault();
          }
        });
      }
      const marker = new Marker({ element: holder, anchor: "top-left" })
        .setLngLat(toLngLat(latlng))
        .addTo(map);
      return {
        setPosition: (next) => marker.setLngLat(toLngLat(next)),
        remove: () => marker.remove(),
      };
    },
    addLine: (path, style) => {
      const id = `tripcanvas-line-${++nextId}`;
      let current = { path, style };
      let state: "waiting" | "drawn" | "removed" = "waiting";
      whenReady(() => {
        if (state === "removed") {
          return;
        }
        map.addSource(id, { type: "geojson", data: lineData(current.path) });
        map.addLayer({
          id,
          type: "line",
          source: id,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: linePaint(current.style),
        });
        lineLayers.push(id);
        state = "drawn";
      });
      return {
        setPath: (next) => {
          current = { ...current, path: next };
          if (state === "drawn") {
            void (map.getSource(id) as GeoJSONSource).setData(lineData(next));
          }
        },
        setStyle: (next) => {
          current = { ...current, style: next };
          if (state === "drawn") {
            setPaint(id, linePaint(next));
          }
        },
        remove: () => {
          if (state === "drawn") {
            map.removeLayer(id);
            map.removeSource(id);
            lineLayers.splice(lineLayers.indexOf(id), 1);
          }
          state = "removed";
        },
      };
    },
    addCircle: (center, meters, style) => {
      // 원에는 이벤트를 달지 않는다. 그래야 원 안을 눌러도 지도의 우클릭과 끌기가 그대로다.
      const id = `tripcanvas-circle-${++nextId}`;
      const fill = `${id}-fill`;
      const outline = `${id}-line`;
      let current = { center, meters, style };
      let state: "waiting" | "drawn" | "removed" = "waiting";
      const update = () =>
        void (map.getSource(id) as GeoJSONSource).setData(
          circleData(current.center, current.meters),
        );
      whenReady(() => {
        if (state === "removed") {
          return;
        }
        map.addSource(id, {
          type: "geojson",
          data: circleData(current.center, current.meters),
        });
        // 원은 선 아래에 둔다. 선이 없으면 맨 위에 넣는다. 핀은 지도 위의 요소라 늘 위에 있다.
        const below = lineLayers[0];
        map.addLayer(
          {
            id: fill,
            type: "fill",
            source: id,
            paint: circleFillPaint(current.style),
          },
          below,
        );
        map.addLayer(
          {
            id: outline,
            type: "line",
            source: id,
            paint: circleLinePaint(current.style),
          },
          below,
        );
        state = "drawn";
      });
      return {
        setCenter: (next) => {
          current = { ...current, center: next };
          if (state === "drawn") {
            update();
          }
        },
        setRadius: (next) => {
          current = { ...current, meters: next };
          if (state === "drawn") {
            update();
          }
        },
        setStyle: (next) => {
          current = { ...current, style: next };
          if (state === "drawn") {
            setPaint(fill, circleFillPaint(next));
            setPaint(outline, circleLinePaint(next));
          }
        },
        remove: () => {
          if (state === "drawn") {
            map.removeLayer(outline);
            map.removeLayer(fill);
            map.removeSource(id);
          }
          state = "removed";
        },
      };
    },
    setDraggable: (enabled) => {
      if (enabled) {
        map.dragPan.enable();
      } else {
        map.dragPan.disable();
      }
    },
    destroy: () => {
      for (const off of [...cleanups]) {
        off();
      }
      cleanups.clear();
      // 카카오와 달리 WebGL 문맥을 붙잡고 있어서 지운다. 브라우저마다 문맥 수에 상한이 있다.
      map.remove();
    },
  };
}
