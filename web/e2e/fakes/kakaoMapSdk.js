// 카카오맵 JS SDK(dapi.kakao.com/v2/maps/sdk.js) 대신 브라우저에 주는 최소한의 가짜다.
// src/map/kakao.d.ts에 적힌 것만 있다. 타일은 없고, 핀 요소는 지도 상자 안에 실제로 놓는다.
// 위도·경도를 그대로 늘린 평면이다. 실제 카카오 투영과 다르다.
(() => {
  const MIN_LEVEL = 1;
  const MAX_LEVEL = 14;
  /** 레벨 1에서 1도가 차지하는 픽셀. 한 레벨 올라갈 때마다 반으로 준다 */
  const PIXELS_PER_DEGREE = 400_000;

  class LatLng {
    constructor(lat, lng) {
      this.lat = lat;
      this.lng = lng;
    }
    getLat() {
      return this.lat;
    }
    getLng() {
      return this.lng;
    }
  }

  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }

  class LatLngBounds {
    constructor(sw, ne) {
      this.points = [sw, ne].filter(Boolean);
    }
    extend(latlng) {
      this.points.push(latlng);
    }
    getSouthWest() {
      return new LatLng(
        Math.min(...this.points.map((p) => p.lat)),
        Math.min(...this.points.map((p) => p.lng)),
      );
    }
    getNorthEast() {
      return new LatLng(
        Math.max(...this.points.map((p) => p.lat)),
        Math.max(...this.points.map((p) => p.lng)),
      );
    }
  }

  class FakeMap {
    constructor(container, { center, level }) {
      this.container = container;
      this.center = center;
      this.level = level;
      this.handlers = new Map();
      this.overlays = new Set();
      if (getComputedStyle(container).position === "static") {
        container.style.position = "relative";
      }
    }
    scale() {
      return PIXELS_PER_DEGREE / 2 ** (this.level - 1);
    }
    toPoint(latlng) {
      const { clientWidth, clientHeight } = this.container;
      return new Point(
        clientWidth / 2 + (latlng.lng - this.center.lng) * this.scale(),
        clientHeight / 2 - (latlng.lat - this.center.lat) * this.scale(),
      );
    }
    toLatLng(point) {
      const { clientWidth, clientHeight } = this.container;
      return new LatLng(
        this.center.lat - (point.y - clientHeight / 2) / this.scale(),
        this.center.lng + (point.x - clientWidth / 2) / this.scale(),
      );
    }
    getProjection() {
      return {
        coordsFromContainerPoint: (point) => this.toLatLng(point),
        containerPointFromCoords: (latlng) => this.toPoint(latlng),
      };
    }
    getCenter() {
      return this.center;
    }
    setCenter(latlng) {
      this.center = latlng;
      this.changed("center_changed");
    }
    panTo(latlng) {
      this.setCenter(latlng);
    }
    getLevel() {
      return this.level;
    }
    setLevel(level) {
      this.level = Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, level));
      this.changed("zoom_changed");
    }
    getBounds() {
      const { clientWidth, clientHeight } = this.container;
      return new LatLngBounds(
        this.toLatLng(new Point(0, clientHeight)),
        this.toLatLng(new Point(clientWidth, 0)),
      );
    }
    setBounds(bounds, top = 0, right = 0, bottom = 0, left = 0) {
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const width = this.container.clientWidth - left - right;
      const height = this.container.clientHeight - top - bottom;
      this.center = new LatLng((sw.lat + ne.lat) / 2, (sw.lng + ne.lng) / 2);
      this.level = MIN_LEVEL;
      while (
        this.level < MAX_LEVEL &&
        ((ne.lng - sw.lng) * this.scale() > width ||
          (ne.lat - sw.lat) * this.scale() > height)
      ) {
        this.level += 1;
      }
      this.changed("bounds_changed");
    }
    setDraggable() {}
    relayout() {
      this.draw();
    }
    draw() {
      for (const overlay of this.overlays) {
        overlay.draw();
      }
    }
    changed(type) {
      this.draw();
      this.emit(type);
      queueMicrotask(() => this.emit("idle"));
    }
    emit(type) {
      for (const handler of [...(this.handlers.get(type) ?? [])]) {
        handler();
      }
    }
  }

  class CustomOverlay {
    constructor({ position, content, map, zIndex }) {
      this.position = position;
      this.map = null;
      this.element = document.createElement("div");
      this.element.style.position = "absolute";
      this.element.style.zIndex = String(zIndex ?? 0);
      this.element.append(content);
      this.setMap(map ?? null);
    }
    setPosition(latlng) {
      this.position = latlng;
      this.draw();
    }
    setMap(map) {
      this.map?.overlays.delete(this);
      this.element.remove();
      this.map = map;
      if (map) {
        map.overlays.add(this);
        map.container.append(this.element);
        this.draw();
      }
    }
    draw() {
      if (this.map) {
        const { x, y } = this.map.toPoint(this.position);
        this.element.style.left = `${x}px`;
        this.element.style.top = `${y}px`;
      }
    }
  }

  // 선은 그리지 않는다. 이 테스트는 동선을 목록으로 확인한다.
  class Polyline {
    setPath() {}
    setOptions() {}
    setMap() {}
  }

  window.kakao = {
    maps: {
      load: (callback) => callback(),
      LatLng,
      Point,
      LatLngBounds,
      Map: FakeMap,
      CustomOverlay,
      Polyline,
      event: {
        addListener(target, type, handler) {
          const handlers = target.handlers.get(type) ?? new Set();
          target.handlers.set(type, handlers.add(handler));
        },
        removeListener(target, type, handler) {
          target.handlers.get(type)?.delete(handler);
        },
      },
    },
  };
})();
