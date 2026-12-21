// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// MapLibre는 WebGL이 있어야 뜬다. 어댑터가 부르는 것만 흉내 낸다.
const maps: FakeMap[] = [];

type Handler = (event?: unknown) => void;

class FakeMap {
  options: Record<string, unknown>;
  center: { lng: number; lat: number };
  zoom: number;
  handlers = new Map<string, Set<Handler>>();
  onceHandlers = new Map<string, Handler[]>();
  sources = new Map<string, unknown>();
  layers: string[] = [];
  removed = false;
  touchZoomRotate = { disableRotation: vi.fn() };
  dragPan = { enable: vi.fn(), disable: vi.fn() };

  constructor(options: Record<string, unknown>) {
    this.options = options;
    const [lng, lat] = options.center as [number, number];
    this.center = { lng, lat };
    this.zoom = options.zoom as number;
    maps.push(this);
  }
  on(type: string, handler: Handler) {
    const set = this.handlers.get(type) ?? new Set();
    set.add(handler);
    this.handlers.set(type, set);
  }
  off(type: string, handler: Handler) {
    this.handlers.get(type)?.delete(handler);
  }
  once(type: string, handler: Handler) {
    this.onceHandlers.set(type, [
      ...(this.onceHandlers.get(type) ?? []),
      handler,
    ]);
  }
  fire(type: string, event?: unknown) {
    for (const handler of this.handlers.get(type) ?? []) {
      handler(event);
    }
    for (const handler of this.onceHandlers.get(type)?.splice(0) ?? []) {
      handler(event);
    }
  }
  getCenter() {
    return this.center;
  }
  getZoom() {
    return this.zoom;
  }
  jumpTo({ center, zoom }: { center?: [number, number]; zoom?: number }) {
    if (center) {
      this.center = { lng: center[0], lat: center[1] };
    }
    if (zoom !== undefined) {
      this.zoom = zoom;
    }
  }
  getStyle() {
    return { layers: [] };
  }
  addSource(id: string, source: unknown) {
    this.sources.set(id, source);
  }
  removeSource(id: string) {
    this.sources.delete(id);
  }
  addLayer(layer: { id: string }, before?: string) {
    const at = before === undefined ? -1 : this.layers.indexOf(before);
    if (at < 0) {
      this.layers.push(layer.id);
    } else {
      this.layers.splice(at, 0, layer.id);
    }
  }
  removeLayer(id: string) {
    this.layers = this.layers.filter((layer) => layer !== id);
  }
  getSource(id: string) {
    return { setData: vi.fn(() => Promise.resolve(id)) };
  }
  setPaintProperty = vi.fn();
  resize = vi.fn();
  remove() {
    this.removed = true;
  }
}

vi.mock("maplibre-gl", () => ({
  Map: FakeMap,
  Marker: class {
    setLngLat() {
      return this;
    }
    addTo() {
      return this;
    }
    remove() {}
  },
  LngLatBounds: class {},
  setWorkerUrl: vi.fn(),
}));
vi.mock("maplibre-gl/dist/maplibre-gl-worker.mjs?url", () => ({
  default: "/worker.js",
}));

const { circleRing, createWorldMapView, levelOf, zoomOf } =
  await import("./worldMapView");

const LINE = { color: "#123456", width: 3, opacity: 1 };

let container: HTMLElement;
beforeEach(() => {
  maps.length = 0;
  container = document.createElement("div");
  document.body.append(container);
});
afterEach(() => {
  container.remove();
});

function lastMap(): FakeMap {
  const map = maps.at(-1);
  if (!map) {
    throw new Error("지도가 없다");
  }
  return map;
}

describe("해외 지도 어댑터(결정 0087)", () => {
  it("레벨은 20에서 확대를 뺀 값이다. 카카오 레벨 상수를 그대로 쓴다", () => {
    expect(zoomOf(3)).toBe(17);
    expect(levelOf(17)).toBe(3);
    const view = createWorldMapView(container, {
      center: { lat: 34.69, lng: 135.5 },
      level: 8,
    });
    const map = lastMap();
    expect(map.options).toMatchObject({
      center: [135.5, 34.69],
      zoom: 12,
      dragRotate: false,
      keyboard: false,
    });
    expect(view.getView()).toEqual({
      center: { lat: 34.69, lng: 135.5 },
      level: 8,
    });
    view.setView({ lat: 1, lng: 2 }, 5);
    expect(map.zoom).toBe(15);
  });

  it("스타일을 받기 전에 그린 선은 기다렸다가 넣고, 그 전에 지운 선은 넣지 않는다", () => {
    const view = createWorldMapView(container);
    const map = lastMap();
    const kept = view.addLine(
      [
        { lat: 0, lng: 0 },
        { lat: 1, lng: 1 },
      ],
      LINE,
    );
    const dropped = view.addLine([{ lat: 0, lng: 0 }], LINE);
    dropped.remove();
    expect(map.layers).toEqual([]);

    map.fire("load");
    expect(map.layers).toEqual(["tripcanvas-line-1"]);

    // 원은 선 아래에 놓인다.
    view.addCircle({ lat: 0, lng: 0 }, 800, {
      strokeColor: "#000000",
      strokeWidth: 1,
      strokeOpacity: 1,
      fillColor: "#000000",
      fillOpacity: 0.1,
    });
    expect(map.layers).toEqual([
      "tripcanvas-circle-3-fill",
      "tripcanvas-circle-3-line",
      "tripcanvas-line-1",
    ]);
    kept.remove();
    expect(map.sources.has("tripcanvas-line-1")).toBe(false);
  });

  it("우클릭한 자리를 위도·경도로 알린다", () => {
    const view = createWorldMapView(container);
    const onMenu = vi.fn();
    const off = view.onContextMenu(onMenu);
    lastMap().fire("contextmenu", { lngLat: { lng: 135.5, lat: 34.69 } });
    expect(onMenu).toHaveBeenCalledWith({ lat: 34.69, lng: 135.5 });
    off();
    lastMap().fire("contextmenu", { lngLat: { lng: 1, lat: 2 } });
    expect(onMenu).toHaveBeenCalledTimes(1);
  });

  it("닫으면 지도를 지운다. WebGL 문맥을 놓는다", () => {
    const view = createWorldMapView(container);
    view.destroy();
    expect(lastMap().removed).toBe(true);
  });

  it("원은 처음 점으로 닫히고 가운데에서 반지름만큼 떨어져 있다", () => {
    const ring = circleRing({ lat: 0, lng: 0 }, 1113.2);
    expect(ring[0]).toEqual(ring.at(-1));
    expect(ring[0]?.[0]).toBeCloseTo(0.01, 5);
    expect(ring[16]?.[1]).toBeCloseTo(0.01, 5);
  });
});
