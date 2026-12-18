// 지도 어댑터. 화면 코드는 이 인터페이스만 쓰고 카카오 SDK를 직접 부르지 않는다(결정 0004, 0016).
// 카카오 구현은 kakaoMapView.ts, 테스트용 가짜는 src/test/fakeMapView.ts에 있다.

import { sameLatLng, type LatLng } from "../geo/latLng";

export { isLatLng, sameLatLng, type LatLng } from "../geo/latLng";

/** 지도 상자 왼쪽 위를 (0, 0)으로 둔 화면 좌표(px). */
export interface Point {
  x: number;
  y: number;
}

export interface MapViewState {
  center: LatLng;
  level: number;
}

/** 두 때의 지도 자리와 확대가 같은지. 그사이 지도가 움직였는지 볼 때 쓴다 */
export function sameView(a: MapViewState, b: MapViewState): boolean {
  return a.level === b.level && sameLatLng(a.center, b.center);
}

/** 지도 영역의 네 꼭짓점. 왼쪽 위부터 시계 방향이다. */
export type Corners = [LatLng, LatLng, LatLng, LatLng];

/** addLine으로 그린 선의 모양 */
export interface LineStyle {
  /** `#RRGGBB` */
  color: string;
  /** 두께(px) */
  width: number;
  /** 0~1 */
  opacity: number;
}

/** addLine으로 그린 선. 핀(addMarker)보다 아래에 그린다 */
export interface LineHandle {
  setPath(path: readonly LatLng[]): void;
  setStyle(style: LineStyle): void;
  remove(): void;
}

/** addCircle로 그린 원의 모양 */
export interface CircleStyle {
  /** 테두리 `#RRGGBB` */
  strokeColor: string;
  /** 테두리 두께(px) */
  strokeWidth: number;
  /** 0~1 */
  strokeOpacity: number;
  /** 안쪽 `#RRGGBB` */
  fillColor: string;
  /** 0~1 */
  fillOpacity: number;
}

/** addCircle로 그린 원. 선보다 아래에 그린다 */
export interface CircleHandle {
  setCenter(center: LatLng): void;
  /** 반지름(m) */
  setRadius(meters: number): void;
  setStyle(style: CircleStyle): void;
  remove(): void;
}

/** addMarker로 얹은 요소. 지도가 움직여도 지도가 위치를 맞춘다. */
export interface MarkerHandle {
  setPosition(latlng: LatLng): void;
  remove(): void;
}

/** 사람이 지도를 움직인 방법. 끌기는 시작과 끝을 나눠 알린다 */
export type UserMove = "dragstart" | "dragend" | "zoom";

/** 지도를 맞출 때 가장자리에 비울 너비(px). 카드나 시트가 덮는 쪽을 더 비운다 */
export interface FitPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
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
  /**
   * 점들이 모두 보이게 맞춘다. padding은 px다. 숫자 하나면 네 쪽이 같다.
   * 점이 하나면 확대는 두고 그 점을 비우고 남은 자리의 가운데로 옮긴다
   */
  fitBounds(latlngs: readonly LatLng[], padding?: number | FitPadding): void;
  /** 지도가 움직이거나 확대가 바뀔 때마다 부른다. 끄는 함수를 돌려준다 */
  onViewChange(callback: () => void): () => void;
  /**
   * 사람이 지도를 끌거나 확대를 바꾸면 부른다. 앱이 옮길 때는 부르지 않는다.
   * 끌기 시작과 확대는 지도가 움직이기 전에 부른다. 끄는 함수를 돌려준다
   */
  onUserMove(callback: (kind: UserMove) => void): () => void;
  /** 지도가 멈추면 부른다. 끄는 함수를 돌려준다 */
  onIdle(callback: () => void): () => void;
  /** 우클릭하거나 길게 누르면(500ms) 그 자리의 위도·경도를 넘긴다. 끄는 함수를 돌려준다 */
  onContextMenu(callback: (latlng: LatLng) => void): () => void;
  /**
   * 요소를 지도 위 latlng에 얹는다. 요소의 왼쪽 위가 그 점에 온다.
   * 요소는 CSS로 자기 기준점을 맞춘다(예: translate(-50%, -100%)).
   */
  addMarker(element: HTMLElement, latlng: LatLng): MarkerHandle;
  /** 점들을 차례로 잇는 선을 그린다. 동선 연결선에 쓴다. 핀 아래에 놓인다 */
  addLine(path: readonly LatLng[], style: LineStyle): LineHandle;
  /**
   * center를 가운데로 반지름 meters(m)인 원을 그린다. 숙소 반경에 쓴다.
   * 선과 핀 아래에 놓이고, 누르기와 끌기를 지도에 그대로 넘긴다
   */
  addCircle(center: LatLng, meters: number, style: CircleStyle): CircleHandle;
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
