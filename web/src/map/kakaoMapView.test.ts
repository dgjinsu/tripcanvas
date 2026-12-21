// @vitest-environment jsdom
// 진짜 카카오 SDK 없이, 어댑터가 카카오 API를 맞게 부르는지 본다. 실제 지도는 합칠 때 브라우저로 확인한다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createKakaoMapView } from "./kakaoMapView";
import { MARKER_ATTRIBUTE, type LatLng } from "./mapView";

type Handler = (...args: unknown[]) => void;

class FakeLatLng {
  constructor(
    readonly lat: number,
    readonly lng: number,
  ) {}
  getLat() {
    return this.lat;
  }
  getLng() {
    return this.lng;
  }
}

class FakePoint {
  constructor(
    readonly x: number,
    readonly y: number,
  ) {}
}

class FakeBounds {
  points: FakeLatLng[] = [];
  constructor(
    private sw?: FakeLatLng,
    private ne?: FakeLatLng,
  ) {}
  extend(latlng: FakeLatLng) {
    this.points.push(latlng);
  }
  getSouthWest() {
    return this.sw!;
  }
  getNorthEast() {
    return this.ne!;
  }
}

/** 1px = 0.001도인 단순한 지도 */
class FakeMap {
  static last: FakeMap;
  center: FakeLatLng;
  level: number;
  draggable = true;
  setBounds = vi.fn();
  panTo = vi.fn();
  constructor(
    readonly container: HTMLElement,
    options: { center: FakeLatLng; level: number },
  ) {
    this.center = options.center;
    this.level = options.level;
    FakeMap.last = this;
  }
  getProjection() {
    return {
      coordsFromContainerPoint: (p: FakePoint) =>
        new FakeLatLng(
          this.center.lat - (p.y - 300) * 0.001,
          this.center.lng + (p.x - 400) * 0.001,
        ),
      containerPointFromCoords: (ll: FakeLatLng) =>
        new FakePoint(
          400 + (ll.lng - this.center.lng) / 0.001,
          300 - (ll.lat - this.center.lat) / 0.001,
        ),
    };
  }
  getCenter() {
    return this.center;
  }
  setCenter(latlng: FakeLatLng) {
    this.center = latlng;
  }
  getLevel() {
    return this.level;
  }
  setLevel(level: number) {
    this.level = level;
  }
  getBounds() {
    return new FakeBounds(new FakeLatLng(37, 126), new FakeLatLng(38, 127));
  }
  setDraggable(draggable: boolean) {
    this.draggable = draggable;
  }
  relayout() {}
}

class FakeOverlay {
  static all: FakeOverlay[] = [];
  map: FakeMap | null;
  position: FakeLatLng;
  constructor(
    readonly options: {
      position: FakeLatLng;
      content: HTMLElement;
      map: FakeMap;
      clickable?: boolean;
      xAnchor?: number;
      yAnchor?: number;
    },
  ) {
    this.map = options.map;
    this.position = options.position;
    FakeOverlay.all.push(this);
  }
  setPosition(latlng: FakeLatLng) {
    this.position = latlng;
  }
  setMap(map: FakeMap | null) {
    this.map = map;
  }
}

class FakePolyline {
  static all: FakePolyline[] = [];
  map: FakeMap | null;
  path: FakeLatLng[];
  constructor(
    public options: {
      map: FakeMap;
      path: FakeLatLng[];
      strokeWeight: number;
      strokeColor: string;
      strokeOpacity: number;
      zIndex: number;
    },
  ) {
    this.map = options.map;
    this.path = options.path;
    FakePolyline.all.push(this);
  }
  setPath(path: FakeLatLng[]) {
    this.path = path;
  }
  setOptions(options: Partial<FakePolyline["options"]>) {
    this.options = { ...this.options, ...options };
  }
  setMap(map: FakeMap | null) {
    this.map = map;
  }
}

class FakeCircle {
  static all: FakeCircle[] = [];
  map: FakeMap | null;
  center: FakeLatLng;
  radius: number;
  constructor(
    public options: {
      map: FakeMap;
      center: FakeLatLng;
      radius: number;
      strokeWeight: number;
      strokeColor: string;
      strokeOpacity: number;
      fillColor: string;
      fillOpacity: number;
      zIndex: number;
    },
  ) {
    this.map = options.map;
    this.center = options.center;
    this.radius = options.radius;
    FakeCircle.all.push(this);
  }
  setPosition(center: FakeLatLng) {
    this.center = center;
  }
  setRadius(radius: number) {
    this.radius = radius;
  }
  setOptions(options: Partial<FakeCircle["options"]>) {
    this.options = { ...this.options, ...options };
  }
  setMap(map: FakeMap | null) {
    this.map = map;
  }
}

let listeners: { target: unknown; type: string; handler: Handler }[];

function emit(type: string, ...args: unknown[]) {
  for (const l of listeners.filter((l) => l.type === type)) {
    l.handler(...args);
  }
}

beforeEach(() => {
  listeners = [];
  FakeOverlay.all = [];
  FakePolyline.all = [];
  FakeCircle.all = [];
  (globalThis as { kakao?: unknown }).kakao = {
    maps: {
      LatLng: FakeLatLng,
      Point: FakePoint,
      LatLngBounds: FakeBounds,
      Map: FakeMap,
      CustomOverlay: FakeOverlay,
      Polyline: FakePolyline,
      Circle: FakeCircle,
      event: {
        addListener: (target: unknown, type: string, handler: Handler) =>
          listeners.push({ target, type, handler }),
        removeListener: (target: unknown, type: string, handler: Handler) => {
          listeners = listeners.filter(
            (l) =>
              !(
                l.target === target &&
                l.type === type &&
                l.handler === handler
              ),
          );
        },
      },
    },
  };
});

afterEach(() => {
  delete (globalThis as { kakao?: unknown }).kakao;
  vi.useRealTimers();
});

const seoul: LatLng = { lat: 37.5665, lng: 126.978 };

describe("카카오 지도 어댑터", () => {
  it("처음 중심과 레벨로 지도를 만들고 좌표를 바꾼다", () => {
    const view = createKakaoMapView(document.createElement("div"), {
      center: seoul,
      level: 7,
    });
    expect(view.getView()).toEqual({ center: seoul, level: 7 });
    expect(view.toPoint(seoul)).toEqual({ x: 400, y: 300 });
    const ll = view.toLatLng({ x: 500, y: 200 });
    expect(ll.lat).toBeCloseTo(seoul.lat + 0.1);
    expect(ll.lng).toBeCloseTo(seoul.lng + 0.1);
  });

  it("네 꼭짓점은 왼쪽 위부터 시계 방향이다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    expect(view.getCorners()).toEqual([
      { lat: 38, lng: 126 },
      { lat: 38, lng: 127 },
      { lat: 37, lng: 127 },
      { lat: 37, lng: 126 },
    ]);
  });

  it("setView는 레벨과 중심을 모두 바꾼다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    view.setView({ lat: 35.1, lng: 129.04 }, 5);
    expect(view.getView()).toEqual({
      center: { lat: 35.1, lng: 129.04 },
      level: 5,
    });
  });

  it("fitBounds: 없으면 그대로, 하나면 옮기기만, 여럿이면 여백을 두고 맞춘다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    const map = FakeMap.last;
    view.fitBounds([]);
    expect(map.setBounds).not.toHaveBeenCalled();

    view.fitBounds([{ lat: 35, lng: 129 }]);
    expect(view.getView().center).toEqual({ lat: 35, lng: 129 });
    expect(map.setBounds).not.toHaveBeenCalled();

    view.fitBounds(
      [
        { lat: 35, lng: 129 },
        { lat: 35.2, lng: 129.2 },
      ],
      32,
    );
    const [bounds, ...padding] = map.setBounds.mock.calls[0] as [
      FakeBounds,
      ...number[],
    ];
    expect(bounds.points.map((p) => [p.lat, p.lng])).toEqual([
      [35, 129],
      [35.2, 129.2],
    ]);
    expect(padding).toEqual([32, 32, 32, 32]);
  });

  it("fitBounds: 아래를 더 비우면 남은 자리에 맞춘다", () => {
    const container = document.createElement("div");
    Object.defineProperty(container, "clientWidth", { value: 800 });
    Object.defineProperty(container, "clientHeight", { value: 600 });
    const view = createKakaoMapView(container);
    const padding = { top: 100, right: 40, bottom: 300, left: 40 };
    const spot = { lat: 35, lng: 129 };
    view.fitBounds([spot], padding);
    // 위 100과 아래 300을 뺀 자리의 가운데는 200이다.
    const point = view.toPoint(spot);
    expect(point.x).toBeCloseTo(400);
    expect(point.y).toBeCloseTo(200);

    view.fitBounds([spot, { lat: 35.2, lng: 129.2 }], padding);
    expect(FakeMap.last.setBounds.mock.calls[0]?.slice(1)).toEqual([
      100, 40, 300, 40,
    ]);
  });

  it("onViewChange, onIdle은 끄는 함수를 돌려주고 destroy가 남은 것을 모두 뗀다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    const onChange = vi.fn();
    const onIdle = vi.fn();
    const off = view.onViewChange(onChange);
    view.onIdle(onIdle);

    emit("center_changed");
    emit("zoom_changed");
    emit("idle");
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onIdle).toHaveBeenCalledOnce();

    off();
    emit("center_changed");
    expect(onChange).toHaveBeenCalledTimes(2);

    view.destroy();
    emit("idle");
    expect(onIdle).toHaveBeenCalledOnce();
    expect(listeners).toHaveLength(0);
  });

  it("onUserMove는 끌기와 사람의 확대만 알린다. 앱이 옮기면 부르지 않는다", () => {
    const container = document.createElement("div");
    const view = createKakaoMapView(container);
    const onUserMove = vi.fn();
    const off = view.onUserMove(onUserMove);

    view.setView({ lat: 35.1, lng: 129.04 }, 5);
    emit("zoom_changed");
    emit("center_changed");
    expect(onUserMove).not.toHaveBeenCalled();

    emit("dragstart");
    expect(onUserMove).toHaveBeenLastCalledWith("dragstart");
    emit("dragend");
    expect(onUserMove).toHaveBeenLastCalledWith("dragend");
    onUserMove.mockClear();
    container.dispatchEvent(new WheelEvent("wheel"));
    expect(onUserMove).toHaveBeenLastCalledWith("zoom");
    container.dispatchEvent(new MouseEvent("dblclick"));
    expect(onUserMove).toHaveBeenCalledTimes(2);

    // 한 손가락은 끌기다. 두 손가락부터 확대로 본다.
    const touch = (count: number) => {
      const event = new Event("touchstart");
      Object.defineProperty(event, "touches", { value: { length: count } });
      container.dispatchEvent(event);
    };
    touch(1);
    expect(onUserMove).toHaveBeenCalledTimes(2);
    touch(2);
    expect(onUserMove).toHaveBeenCalledTimes(3);

    // 핀을 두 번 누르는 것은 지도 확대가 아니다.
    const pin = document.createElement("button");
    pin.setAttribute(MARKER_ATTRIBUTE, "");
    container.append(pin);
    pin.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(onUserMove).toHaveBeenCalledTimes(3);

    off();
    container.dispatchEvent(new WheelEvent("wheel"));
    emit("dragstart");
    emit("dragend");
    expect(onUserMove).toHaveBeenCalledTimes(3);
  });

  it("우클릭은 카카오 rightclick으로, 길게 누르기는 포인터로 받고, 브라우저 메뉴는 막는다", () => {
    vi.useFakeTimers();
    const container = document.createElement("div");
    const view = createKakaoMapView(container, { center: seoul, level: 7 });
    const onMenu = vi.fn();
    const off = view.onContextMenu(onMenu);

    emit("rightclick", {
      latLng: new FakeLatLng(37.1, 127.1),
      point: new FakePoint(1, 2),
    });
    expect(onMenu).toHaveBeenLastCalledWith({ lat: 37.1, lng: 127.1 });

    vi.advanceTimersByTime(1000);
    container.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 1,
        pointerType: "touch",
        clientX: 400,
        clientY: 300,
      }),
    );
    vi.advanceTimersByTime(500);
    expect(onMenu).toHaveBeenCalledTimes(2);
    expect(onMenu).toHaveBeenLastCalledWith(seoul);

    // 안드로이드는 길게 누르면 contextmenu도 낸다. 같은 동작을 두 번 알리지 않는다.
    emit("rightclick", {
      latLng: new FakeLatLng(37.1, 127.1),
      point: new FakePoint(1, 2),
    });
    expect(onMenu).toHaveBeenCalledTimes(2);

    const menu = new MouseEvent("contextmenu", { cancelable: true });
    container.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);

    off();
    vi.advanceTimersByTime(1000);
    emit("rightclick", {
      latLng: new FakeLatLng(37.1, 127.1),
      point: new FakePoint(1, 2),
    });
    expect(onMenu).toHaveBeenCalledTimes(2);
  });

  it("addMarker는 누를 수 있는 오버레이로 얹고 위치 바꾸기와 내리기를 돌려준다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    const element = document.createElement("button");
    const marker = view.addMarker(element, seoul);
    const [overlay] = FakeOverlay.all;
    expect(overlay?.options.content).toBe(element);
    expect(overlay?.options.clickable).toBe(true);
    expect([overlay?.options.xAnchor, overlay?.options.yAnchor]).toEqual([
      0, 0,
    ]);
    expect(element.hasAttribute(MARKER_ATTRIBUTE)).toBe(true);

    marker.setPosition({ lat: 35, lng: 129 });
    expect([overlay?.position.lat, overlay?.position.lng]).toEqual([35, 129]);
    marker.remove();
    expect(overlay?.map).toBeNull();
  });

  it("addLine은 핀 아래에 선을 그리고 점, 모양 바꾸기와 내리기를 돌려준다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    const line = view.addLine([seoul, { lat: 35, lng: 129 }], {
      color: "#2563EB",
      width: 4,
      opacity: 1,
    });
    const [polyline] = FakePolyline.all;
    expect(polyline?.map).toBe(FakeMap.last);
    expect(polyline?.path.map((p) => [p.lat, p.lng])).toEqual([
      [seoul.lat, seoul.lng],
      [35, 129],
    ]);
    expect(polyline?.options).toMatchObject({
      strokeColor: "#2563EB",
      strokeWeight: 4,
      strokeOpacity: 1,
    });
    view.addMarker(document.createElement("button"), seoul);
    const markerZ = (FakeOverlay.all[0]?.options as { zIndex?: number }).zIndex;
    expect(polyline?.options.zIndex).toBeLessThan(markerZ ?? 0);

    line.setPath([seoul]);
    expect(polyline?.path).toHaveLength(1);
    line.setStyle({ color: "#C2410C", width: 3, opacity: 0.3 });
    expect(polyline?.options).toMatchObject({
      strokeColor: "#C2410C",
      strokeWeight: 3,
      strokeOpacity: 0.3,
    });
    line.remove();
    expect(polyline?.map).toBeNull();
  });

  it("addCircle은 선 아래에 원을 그리고 가운데, 반지름, 모양 바꾸기와 내리기를 돌려준다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    const style = {
      strokeColor: "#1A1D23",
      strokeWidth: 1,
      strokeOpacity: 0.4,
      fillColor: "#1A1D23",
      fillOpacity: 0.05,
    };
    const handle = view.addCircle(seoul, 1200, style);
    const [circle] = FakeCircle.all;
    expect(circle?.map).toBe(FakeMap.last);
    expect([circle?.center.lat, circle?.center.lng]).toEqual([
      seoul.lat,
      seoul.lng,
    ]);
    expect(circle?.radius).toBe(1200);
    expect(circle?.options).toMatchObject({
      strokeColor: "#1A1D23",
      strokeWeight: 1,
      strokeOpacity: 0.4,
      fillColor: "#1A1D23",
      fillOpacity: 0.05,
    });
    view.addLine([seoul, { lat: 35, lng: 129 }], {
      color: "#2563EB",
      width: 4,
      opacity: 1,
    });
    expect(circle?.options.zIndex).toBeLessThan(
      FakePolyline.all[0]?.options.zIndex ?? 0,
    );
    // 원에는 이벤트를 달지 않는다. 원 안의 우클릭도 지도가 받는다.
    expect(listeners.some((l) => l.target === circle)).toBe(false);

    handle.setCenter({ lat: 35, lng: 129 });
    expect([circle?.center.lat, circle?.center.lng]).toEqual([35, 129]);
    handle.setRadius(800);
    expect(circle?.radius).toBe(800);
    handle.setStyle({ ...style, strokeWidth: 2, fillOpacity: 0.1 });
    expect(circle?.options).toMatchObject({
      strokeWeight: 2,
      fillOpacity: 0.1,
    });
    handle.remove();
    expect(circle?.map).toBeNull();
  });

  it("setDraggable은 지도 끌기를 켜고 끈다", () => {
    const view = createKakaoMapView(document.createElement("div"));
    view.setDraggable(false);
    expect(FakeMap.last.draggable).toBe(false);
    view.setDraggable(true);
    expect(FakeMap.last.draggable).toBe(true);
  });
});
