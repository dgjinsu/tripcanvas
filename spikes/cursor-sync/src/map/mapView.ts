// 지도 어댑터. 화면 코드는 이 인터페이스만 쓰고 카카오 SDK를 직접 부르지 않는다(결정 0004).
export type LatLng = { lat: number; lng: number };
export type Point = { x: number; y: number };

export interface AnchoredElement {
  setPosition(latlng: LatLng): void;
  remove(): void;
}

export interface MapView {
  readonly container: HTMLElement;
  /** 지도 상자 안의 화면 좌표 → 위도·경도 */
  toLatLng(point: Point): LatLng;
  /** 위도·경도 → 지도 상자 안의 화면 좌표. 화면 밖이면 상자 범위를 벗어난 값이 나온다 */
  toPoint(latlng: LatLng): Point;
  getView(): { center: LatLng; level: number };
  panTo(latlng: LatLng): void;
  /** 이동·확대가 바뀔 때마다 부른다. 끄는 함수를 돌려준다 */
  onViewChange(callback: () => void): () => void;
  /** 지도가 직접 위치를 맞춰 주는 요소(카카오 CustomOverlay). 그리는 방식 비교용 */
  addAnchored(element: HTMLElement, latlng: LatLng): AnchoredElement;
}

let sdkPromise: Promise<void> | null = null;

export function loadKakaoSdk(appKey: string): Promise<void> {
  sdkPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(appKey)}&autoload=false`;
    script.onload = () => kakao.maps.load(() => resolve());
    script.onerror = () => reject(new Error("카카오맵 SDK를 불러오지 못했다"));
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export function createKakaoMapView(
  container: HTMLElement,
  initial: { center: LatLng; level: number },
): MapView {
  const toKakao = (ll: LatLng) => new kakao.maps.LatLng(ll.lat, ll.lng);
  const fromKakao = (ll: kakao.maps.LatLng): LatLng => ({ lat: ll.getLat(), lng: ll.getLng() });

  const map = new kakao.maps.Map(container, { center: toKakao(initial.center), level: initial.level });

  return {
    container,
    toLatLng: ({ x, y }) =>
      fromKakao(map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(x, y))),
    toPoint: (latlng) => {
      const p = map.getProjection().containerPointFromCoords(toKakao(latlng));
      return { x: p.x, y: p.y };
    },
    getView: () => ({ center: fromKakao(map.getCenter()), level: map.getLevel() }),
    panTo: (latlng) => map.panTo(toKakao(latlng)),
    onViewChange: (callback) => {
      const types = ["center_changed", "zoom_changed", "bounds_changed"];
      const handler = () => callback();
      for (const type of types) kakao.maps.event.addListener(map, type, handler);
      return () => {
        for (const type of types) kakao.maps.event.removeListener(map, type, handler);
      };
    },
    addAnchored: (element, latlng) => {
      const overlay = new kakao.maps.CustomOverlay({
        position: toKakao(latlng),
        content: element,
        map,
        xAnchor: 0,
        yAnchor: 0,
        zIndex: 10,
      });
      return {
        setPosition: (ll) => overlay.setPosition(toKakao(ll)),
        remove: () => overlay.setMap(null),
      };
    },
  };
}
