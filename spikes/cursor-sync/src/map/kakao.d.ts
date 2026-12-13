// 데모에서 쓰는 카카오맵 JS SDK의 일부만 적은 타입.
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
    getSouthWest(): LatLng;
    getNorthEast(): LatLng;
  }

  class MapProjection {
    coordsFromContainerPoint(point: Point): LatLng;
    containerPointFromCoords(latlng: LatLng): Point;
  }

  class Map {
    constructor(container: HTMLElement, options: { center: LatLng; level: number });
    getProjection(): MapProjection;
    getCenter(): LatLng;
    getLevel(): number;
    getBounds(): LatLngBounds;
    panTo(latlng: LatLng): void;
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

  namespace event {
    function addListener(target: unknown, type: string, handler: (...args: unknown[]) => void): void;
    function removeListener(target: unknown, type: string, handler: (...args: unknown[]) => void): void;
  }
}
