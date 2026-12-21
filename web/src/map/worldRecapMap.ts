import { LngLatBounds, Map as MapLibreMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { RecapMapLine } from "./kakaoRecapMap";
// worldMapView를 가져오면 지도 작업자 주소(setWorkerUrl)도 함께 정해진다.
import { WORLD_MAP_STYLE } from "./worldMapView";

// 해외 여행 기록의 지도 한 장(결정 0082, 0088). 카카오 기록 지도와 같이 선과 번호만 그리고 누를 것이 없다.
// 사람이 찍었거나 OpenStreetMap에서 받은 좌표만 받는다.

/** 점 하나만 있을 때의 확대 정도. 동네가 보인다 */
const SINGLE_POINT_ZOOM = 15;
const FIT_PADDING = 40;
const MAX_FIT_ZOOM = 16;

/**
 * `container`에 지도를 그린다. 지운 뒤에는 돌려준 함수를 부른다.
 * 지도를 띄우지 못하면 던진다. 화면은 지도 없이 목록만 보여 준다.
 */
export async function drawWorldRecapMap(
  container: HTMLElement,
  lines: readonly RecapMapLine[],
): Promise<() => void> {
  const all = lines.flatMap((line) => line.points);
  const first = all[0];
  if (!first) {
    return () => undefined;
  }
  const map = new MapLibreMap({
    container,
    style: WORLD_MAP_STYLE,
    center: [first.lng, first.lat],
    zoom: SINGLE_POINT_ZOOM,
    interactive: false,
    attributionControl: { compact: true },
  });
  if (all.length > 1) {
    const bounds = new LngLatBounds();
    all.forEach((p) => bounds.extend([p.lng, p.lat]));
    map.fitBounds(bounds, {
      padding: FIT_PADDING,
      animate: false,
      maxZoom: MAX_FIT_ZOOM,
    });
  }

  await new Promise<void>((resolve, reject) => {
    map.once("load", () => resolve());
    map.once("error", (event) =>
      reject(
        event.error instanceof Error
          ? event.error
          : new Error("지도를 띄우지 못했다"),
      ),
    );
  });

  lines.forEach((line, index) => {
    if (line.points.length > 1) {
      const id = `recap-line-${index}`;
      map.addSource(id, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: line.points.map((p) => [p.lng, p.lat]),
          },
        },
      });
      map.addLayer({
        id,
        type: "line",
        source: id,
        paint: {
          "line-color": line.color,
          "line-width": 4,
          "line-opacity": 0.85,
        },
      });
    }
  });
  for (const line of lines) {
    for (const point of line.points) {
      const marker = document.createElement("span");
      marker.className = "recap-map-marker";
      marker.style.background = line.color;
      // 글로만 넣는다. 기록의 값은 HTML로 읽지 않는다.
      marker.textContent = point.label;
      new Marker({ element: marker })
        .setLngLat([point.lng, point.lat])
        .addTo(map);
    }
  }
  return () => {
    map.remove();
    container.replaceChildren();
  };
}
