import { vi, type Mock } from "vitest";
import {
  INITIAL_VIEW,
  MARKER_ATTRIBUTE,
  type CircleStyle,
  type Corners,
  type LatLng,
  type LineStyle,
  type MapFactory,
  type MapLoader,
  type MapView,
  type MapViewState,
  type Point,
  type UserMove,
} from "../map/mapView";

// 카카오 없이 지도 어댑터를 흉내 낸다. 투영은 단순한 선형이다.
// 레벨 L에서 1px이 위도·경도 BASE_DEGREES_PER_PX × 2^(L-1)도다. 레벨이 1 오르면 두 배로 넓게 본다.
//
//   const map = createFakeMapView({ width: 800, height: 600 });
//   map.moveTo({ lat: 37.5, lng: 127 });   // 끌기·확대 흉내. onViewChange와 onIdle을 부른다
//   map.fireContextMenu({ lat, lng });      // 우클릭·길게 누르기 흉내
//   map.lines();                            // addLine으로 그린 선의 점과 모양
//   map.circles();                          // addCircle로 그린 원의 가운데, 반지름, 모양
//
// jsdom에는 레이아웃이 없어서 지도 상자의 clientWidth·clientHeight를 width·height로 박아 둔다.
// getBoundingClientRect는 (0, 0)에서 시작하므로 clientX·clientY가 곧 지도 상자 안 좌표다.

export const BASE_DEGREES_PER_PX = 0.0001;

export interface FakeMarker {
  element: HTMLElement;
  latlng: LatLng;
  /** 지도 상자 안에서 요소를 담은 div */
  wrapper: HTMLElement;
}

export interface FakeLine {
  path: LatLng[];
  style: LineStyle;
}

export interface FakeCircle {
  center: LatLng;
  /** 반지름(m) */
  radius: number;
  style: CircleStyle;
}

export interface FakeMapView extends MapView {
  readonly width: number;
  readonly height: number;
  /** 지도를 옮긴다. onViewChange를 부르고, idle이 true면(기본) onIdle도 부른다 */
  moveTo(center: LatLng, level?: number, idle?: boolean): void;
  /** 사람이 끌기 흉내. 지나는 가운데를 차례로 준다. onUserMove로 시작과 끝을 알린다 */
  userDrag(...path: LatLng[]): void;
  /** 끌기 시작만 흉내. 지도는 아직 움직이지 않는다 */
  userDragStart(): void;
  /** 사람이 확대 흉내. 가운데는 그대로 두거나 포인터 쪽으로 옮긴다 */
  userZoom(level: number, center?: LatLng): void;
  /** 지도 상자 높이를 바꾼다. 카카오의 relayout처럼 왼쪽 위를 지키고 가운데가 옮겨진다 */
  resizeHeight(height: number): void;
  fireContextMenu(latlng: LatLng): void;
  markers(): FakeMarker[];
  /** 그려 둔 선. 그린 순서다 */
  lines(): FakeLine[];
  /** 그려 둔 원. 그린 순서다 */
  circles(): FakeCircle[];
  draggable(): boolean;
  panTo: Mock<(latlng: LatLng) => void>;
  setView: Mock<(center: LatLng, level: number) => void>;
  fitBounds: Mock<MapView["fitBounds"]>;
  setDraggable: Mock<(enabled: boolean) => void>;
}

export function createFakeMapView(
  options: {
    width?: number;
    height?: number;
    initial?: MapViewState;
    container?: HTMLElement;
  } = {},
): FakeMapView {
  const width = options.width ?? 800;
  let height = options.height ?? 600;
  const container = options.container ?? document.createElement("div");
  Object.defineProperty(container, "clientWidth", {
    configurable: true,
    get: () => width,
  });
  Object.defineProperty(container, "clientHeight", {
    configurable: true,
    get: () => height,
  });

  let view: MapViewState = { ...(options.initial ?? INITIAL_VIEW) };
  let draggable = true;
  const viewListeners = new Set<() => void>();
  const idleListeners = new Set<() => void>();
  const userListeners = new Set<(kind: UserMove) => void>();
  const menuListeners = new Set<(latlng: LatLng) => void>();
  const markers = new Set<FakeMarker>();
  const lines = new Set<FakeLine>();
  const circles = new Set<FakeCircle>();

  const scale = () => BASE_DEGREES_PER_PX * 2 ** (view.level - 1);
  const toPoint = (latlng: LatLng): Point => ({
    x: width / 2 + (latlng.lng - view.center.lng) / scale(),
    y: height / 2 - (latlng.lat - view.center.lat) / scale(),
  });
  const toLatLng = (point: Point): LatLng => ({
    lat: view.center.lat - (point.y - height / 2) * scale(),
    lng: view.center.lng + (point.x - width / 2) * scale(),
  });

  const place = (marker: FakeMarker) => {
    const point = toPoint(marker.latlng);
    marker.wrapper.style.left = `${point.x}px`;
    marker.wrapper.style.top = `${point.y}px`;
  };

  const moveTo = (center: LatLng, level = view.level, idle = true) => {
    view = { center, level };
    for (const marker of markers) {
      place(marker);
    }
    for (const listener of [...viewListeners]) {
      listener();
    }
    if (idle) {
      for (const listener of [...idleListeners]) {
        listener();
      }
    }
  };

  const userMove = (kind: UserMove) => {
    for (const listener of [...userListeners]) {
      listener(kind);
    }
  };

  const subscribe =
    <T>(set: Set<T>) =>
    (listener: T) => {
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    };

  return {
    container,
    width,
    get height() {
      return height;
    },
    toLatLng,
    toPoint,
    getView: () => ({ center: { ...view.center }, level: view.level }),
    getCorners: (): Corners => [
      toLatLng({ x: 0, y: 0 }),
      toLatLng({ x: width, y: 0 }),
      toLatLng({ x: width, y: height }),
      toLatLng({ x: 0, y: height }),
    ],
    panTo: vi.fn((latlng: LatLng) => moveTo(latlng)),
    setView: vi.fn((center: LatLng, level: number) => moveTo(center, level)),
    fitBounds: vi.fn<MapView["fitBounds"]>((latlngs) => {
      const [first] = latlngs;
      if (first) {
        moveTo(first);
      }
    }),
    onViewChange: subscribe(viewListeners),
    onUserMove: subscribe(userListeners),
    onIdle: subscribe(idleListeners),
    onContextMenu: subscribe(menuListeners),
    addMarker: (element, latlng) => {
      // 카카오 구현처럼 표시를 단다. 길게 누르기가 핀 위 누르기를 무시하는 데 쓴다.
      element.setAttribute(MARKER_ATTRIBUTE, "");
      const wrapper = document.createElement("div");
      wrapper.style.position = "absolute";
      wrapper.dataset.testid = "fake-marker";
      wrapper.appendChild(element);
      container.appendChild(wrapper);
      const marker: FakeMarker = { element, latlng, wrapper };
      markers.add(marker);
      place(marker);
      return {
        setPosition: (next) => {
          marker.latlng = next;
          place(marker);
        },
        remove: () => {
          markers.delete(marker);
          wrapper.remove();
        },
      };
    },
    addLine: (path, style) => {
      const line: FakeLine = { path: [...path], style: { ...style } };
      lines.add(line);
      return {
        setPath: (next) => {
          line.path = [...next];
        },
        setStyle: (next) => {
          line.style = { ...next };
        },
        remove: () => {
          lines.delete(line);
        },
      };
    },
    addCircle: (center, radius, style) => {
      const circle: FakeCircle = { center, radius, style: { ...style } };
      circles.add(circle);
      return {
        setCenter: (next) => {
          circle.center = next;
        },
        setRadius: (next) => {
          circle.radius = next;
        },
        setStyle: (next) => {
          circle.style = { ...next };
        },
        remove: () => {
          circles.delete(circle);
        },
      };
    },
    setDraggable: vi.fn((enabled: boolean) => {
      draggable = enabled;
    }),
    destroy: () => {
      viewListeners.clear();
      idleListeners.clear();
      userListeners.clear();
      menuListeners.clear();
    },
    moveTo,
    resizeHeight: (next) => {
      const center = toLatLng({ x: width / 2, y: next / 2 });
      height = next;
      // 테스트가 크기를 덮어썼어도 바뀐 높이가 보이게 다시 박는다.
      Object.defineProperty(container, "clientHeight", {
        configurable: true,
        get: () => height,
      });
      moveTo(center);
    },
    userDragStart: () => userMove("dragstart"),
    userDrag: (...path) => {
      userMove("dragstart");
      path.forEach((center) => moveTo(center));
      userMove("dragend");
    },
    userZoom: (level, center = view.center) => {
      userMove("zoom");
      moveTo(center, level);
    },
    fireContextMenu: (latlng) => {
      for (const listener of [...menuListeners]) {
        listener(latlng);
      }
    },
    markers: () => [...markers],
    lines: () => [...lines],
    circles: () => [...circles],
    draggable: () => draggable,
  };
}

/** MapCanvas에 넘길 불러오기. 만든 가짜 지도는 created()로 꺼낸다 */
export function fakeMapLoader(
  options: Parameters<typeof createFakeMapView>[0] = {},
): MapLoader & { created: () => FakeMapView | null } {
  let created: FakeMapView | null = null;
  const factory: MapFactory = (container, initial) => {
    created = createFakeMapView({ ...options, container, initial });
    return created;
  };
  const loader = () => Promise.resolve(factory);
  return Object.assign(loader, { created: () => created });
}
