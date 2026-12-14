// 지도 어댑터. 화면 코드는 이 인터페이스만 쓰고 카카오 SDK를 직접 부르지 않는다(결정 0004, 0016).
// 카카오 구현은 kakaoMapView.ts, 테스트용 가짜는 src/test/fakeMapView.ts에 있다.

export interface LatLng {
  lat: number;
  lng: number;
}

/** 지도 상자 왼쪽 위를 (0, 0)으로 둔 화면 좌표(px). */
export interface Point {
  x: number;
  y: number;
}

export interface MapViewState {
  center: LatLng;
  level: number;
}

/** 지도 영역의 네 꼭짓점. 왼쪽 위부터 시계 방향이다. */
export type Corners = [LatLng, LatLng, LatLng, LatLng];

/** addMarker로 얹은 요소. 지도가 움직여도 지도가 위치를 맞춘다. */
export interface MarkerHandle {
  setPosition(latlng: LatLng): void;
  remove(): void;
}

export interface MapView {
  /** 지도 상자. 포인터 이벤트를 받을 때 쓴다. 안쪽 DOM은 지도 라이브러리의 것이다 */
  readonly container: HTMLElement;
  /** 지도 상자 안 화면 좌표 → 위도·경도 */
  toLatLng(point: Point): LatLng;
  /** 위도·경도 → 지도 상자 안 화면 좌표. 화면 밖이면 상자 범위를 벗어난 값이 나온다 */
  toPoint(latlng: LatLng): Point;
  getView(): MapViewState;
  getCorners(): Corners;
  panTo(latlng: LatLng): void;
  setView(center: LatLng, level: number): void;
  /** 점들이 모두 보이게 맞춘다. 점이 하나면 그 점으로 옮기기만 한다. padding은 px다 */
  fitBounds(latlngs: readonly LatLng[], padding?: number): void;
  /** 지도가 움직이거나 확대가 바뀔 때마다 부른다. 끄는 함수를 돌려준다 */
  onViewChange(callback: () => void): () => void;
  /** 지도가 멈추면 부른다. 끄는 함수를 돌려준다 */
  onIdle(callback: () => void): () => void;
  /** 우클릭하거나 길게 누르면(500ms) 그 자리의 위도·경도를 넘긴다. 끄는 함수를 돌려준다 */
  onContextMenu(callback: (latlng: LatLng) => void): () => void;
  /**
   * 요소를 지도 위 latlng에 얹는다. 요소의 왼쪽 위가 그 점에 온다.
   * 요소는 CSS로 자기 기준점을 맞춘다(예: translate(-50%, -100%)).
   */
  addMarker(element: HTMLElement, latlng: LatLng): MarkerHandle;
  /** 핀을 끄는 동안 지도 끌기를 막는다 */
  setDraggable(enabled: boolean): void;
  /** 어댑터가 단 이벤트를 모두 뗀다. 지도 상자는 그대로 둔다 */
  destroy(): void;
}

/** 지도 상자에 지도를 만든다. 라이브러리를 다 불러온 뒤에 부른다 */
export type MapFactory = (
  container: HTMLElement,
  initial: MapViewState,
) => MapView;

/** 지도 라이브러리를 불러오고 지도를 만드는 함수를 돌려준다. 실패하면 거절한다 */
export type MapLoader = () => Promise<MapFactory>;

/** 서울시청 */
export const SEOUL_CITY_HALL: LatLng = { lat: 37.5665, lng: 126.978 };

/** 처음 지도. 그리기 가능한 핀이 있으면 화면이 fitBounds로 다시 맞춘다(결정 0016). */
export const INITIAL_VIEW: MapViewState = { center: SEOUL_CITY_HALL, level: 7 };

/** addMarker로 얹은 요소에 붙는 표시. 길게 누르기는 이 안에서 시작한 누르기를 무시한다. */
export const MARKER_ATTRIBUTE = "data-map-marker";

/**
 * 지도 상자와 그 위 층(핀 밖의 커서 층 등)을 감싼 요소에 붙는 표시. MapCanvas가 붙인다.
 * 내 커서 보내기는 포인터가 이 안에 있으면 지도 위로 본다.
 */
export const MAP_AREA_ATTRIBUTE = "data-map-area";

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 위도 -90~90, 경도 -180~180 안의 숫자인지 본다. */
export function isLatLng(value: unknown): value is LatLng {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const { lat, lng } = value as Record<string, unknown>;
  return (
    isFiniteNumber(lat) &&
    isFiniteNumber(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function sameLatLng(a: LatLng, b: LatLng): boolean {
  return a.lat === b.lat && a.lng === b.lng;
}
