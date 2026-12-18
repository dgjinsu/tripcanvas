// 카카오맵 JS SDK에서 쓰는 것만 적은 타입. 카카오를 부르는 코드는 src/map/kakao*.ts에만 둔다(결정 0004).
declare namespace kakao.maps {
  function load(callback: () => void): void;

  class LatLng {
    constructor(lat: number, lng: number);
    getLat(): number;
    getLng(): number;
  }

  class Point {
    constructor(x: number, y: number);
    x: number;
    y: number;
  }

  class LatLngBounds {
    constructor(sw?: LatLng, ne?: LatLng);
    extend(latlng: LatLng): void;
    getSouthWest(): LatLng;
    getNorthEast(): LatLng;
  }

  class MapProjection {
    coordsFromContainerPoint(point: Point): LatLng;
    containerPointFromCoords(latlng: LatLng): Point;
  }

  class Map {
    constructor(
      container: HTMLElement,
      options: { center: LatLng; level: number },
    );
    getProjection(): MapProjection;
    getCenter(): LatLng;
    setCenter(latlng: LatLng): void;
    getLevel(): number;
    setLevel(level: number): void;
    getBounds(): LatLngBounds;
    setBounds(
      bounds: LatLngBounds,
      paddingTop?: number,
      paddingRight?: number,
      paddingBottom?: number,
      paddingLeft?: number,
    ): void;
    panTo(latlng: LatLng): void;
    setDraggable(draggable: boolean): void;
    relayout(): void;
  }

  class CustomOverlay {
    constructor(options: {
      position: LatLng;
      content: HTMLElement | string;
      map?: Map;
      xAnchor?: number;
      yAnchor?: number;
      zIndex?: number;
      clickable?: boolean;
    });
    setPosition(latlng: LatLng): void;
    setMap(map: Map | null): void;
  }

  interface PolylineOptions {
    map?: Map | null;
    path?: LatLng[];
    strokeWeight?: number;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeStyle?: string;
    zIndex?: number;
  }

  class Polyline {
    constructor(options: PolylineOptions);
    setPath(path: LatLng[]): void;
    setOptions(options: PolylineOptions): void;
    setMap(map: Map | null): void;
  }

  interface CircleOptions {
    map?: Map | null;
    center?: LatLng;
    /** 반지름(m) */
    radius?: number;
    strokeWeight?: number;
    strokeColor?: string;
    strokeOpacity?: number;
    strokeStyle?: string;
    fillColor?: string;
    fillOpacity?: number;
    zIndex?: number;
  }

  class Circle {
    constructor(options: CircleOptions);
    setPosition(center: LatLng): void;
    setRadius(meters: number): void;
    setOptions(options: CircleOptions): void;
    setMap(map: Map | null): void;
  }

  /** click, rightclick 같은 지도 마우스 이벤트가 넘기는 값 */
  interface MouseEvent {
    latLng: LatLng;
    point: Point;
  }

  namespace event {
    function addListener(
      target: unknown,
      type: string,
      handler: (...args: never[]) => void,
    ): void;
    function removeListener(
      target: unknown,
      type: string,
      handler: (...args: never[]) => void,
    ): void;
  }
}
