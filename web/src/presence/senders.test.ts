// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LatLng } from "../map/mapView";
import { createFakeMapView, type FakeMapView } from "../test/fakeMapView";
import type { PresenceCursor, PresenceDrag } from "./awareness";
import {
  createDragSender,
  startLocalCursor,
  startViewportSender,
} from "./senders";

function move(map: FakeMapView, x: number, y: number) {
  // 지도 라이브러리 안쪽 요소에서 일어난 움직임도 받는다.
  const inner = map.container.firstElementChild ?? map.container;
  inner.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y }),
  );
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("내 커서 보내기", () => {
  let map: FakeMapView;
  let sent: (PresenceCursor | null)[];
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    map = createFakeMapView({ width: 800, height: 600 });
    map.container.appendChild(document.createElement("div"));
    document.body.appendChild(map.container);
    sent = [];
    stop = startLocalCursor({
      map,
      send: (cursor) => sent.push(cursor),
      now: () => 1234,
    });
  });

  afterEach(() => {
    stop();
    map.container.remove();
    setVisibility("visible");
    vi.useRealTimers();
  });

  it("포인터 아래 위도·경도와 보낸 시각을 보낸다. 화면 픽셀은 보내지 않는다", () => {
    move(map, 500, 200);
    expect(sent).toEqual([{ ...map.toLatLng({ x: 500, y: 200 }), t: 1234 }]);
  });

  it("초당 20번까지만 보내고 멈춘 자리는 꼭 보낸다", () => {
    for (let i = 0; i < 120; i += 1) {
      move(map, i, i);
      vi.advanceTimersByTime(1000 / 120);
    }
    vi.runAllTimers();
    expect(sent.length).toBeLessThanOrEqual(21);
    expect(sent.at(-1)).toEqual({
      ...map.toLatLng({ x: 119, y: 119 }),
      t: 1234,
    });
  });

  it("지도가 움직이면 포인터가 가만히 있어도 그 아래 장소를 다시 보낸다", () => {
    move(map, 400, 300);
    vi.advanceTimersByTime(100);
    const busan: LatLng = { lat: 35.1, lng: 129.04 };
    map.moveTo(busan, 5);
    vi.runAllTimers();
    expect(sent.at(-1)).toEqual({ ...busan, t: 1234 });
  });

  it("포인터가 없으면 지도가 움직여도 보내지 않는다", () => {
    map.moveTo({ lat: 35, lng: 129 });
    vi.runAllTimers();
    expect(sent).toEqual([]);
  });

  it("지도를 떠나면 null을 보내고, 기다리던 값을 버린다", () => {
    move(map, 10, 10);
    move(map, 20, 20);
    map.container.dispatchEvent(new PointerEvent("pointerleave"));
    vi.runAllTimers();
    expect(sent).toEqual([
      { ...map.toLatLng({ x: 10, y: 10 }), t: 1234 },
      null,
    ]);
  });

  it("보낸 적이 없으면 떠나도 null을 보내지 않는다", () => {
    map.container.dispatchEvent(new PointerEvent("pointerleave"));
    expect(sent).toEqual([]);
  });

  it("탭이 가려지면 null을 보낸다", () => {
    move(map, 10, 10);
    setVisibility("hidden");
    expect(sent.at(-1)).toBeNull();
  });

  it("끄면 null을 보내고 더는 보내지 않는다", () => {
    move(map, 10, 10);
    const first = { ...map.toLatLng({ x: 10, y: 10 }), t: 1234 };
    stop();
    move(map, 30, 30);
    map.moveTo({ lat: 35, lng: 129 });
    vi.runAllTimers();
    expect(sent).toEqual([first, null]);
  });
});

describe("보는 영역 보내기", () => {
  it("시작할 때와 지도가 멈출 때 네 꼭짓점을 보낸다. 움직이는 중에는 보내지 않는다", () => {
    const map = createFakeMapView({ width: 800, height: 600 });
    const send = vi.fn();
    const stop = startViewportSender({ map, send });
    expect(send).toHaveBeenLastCalledWith(map.getCorners());
    const [topLeft, topRight, bottomRight, bottomLeft] = map.getCorners();
    expect(topLeft.lat).toBeGreaterThan(bottomLeft.lat);
    expect(topRight.lng).toBeGreaterThan(topLeft.lng);
    expect(bottomRight).toEqual({ lat: bottomLeft.lat, lng: topRight.lng });

    map.moveTo({ lat: 35, lng: 129 }, 7, false);
    expect(send).toHaveBeenCalledTimes(1);
    map.moveTo({ lat: 35, lng: 129 }, 7, true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(map.getCorners());

    stop();
    map.moveTo({ lat: 36, lng: 128 });
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("끄는 핀 위치 보내기", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("초당 20번까지 보내고, 끝내면 기다리던 위치를 버리고 null을 보낸다", () => {
    const sent: (PresenceDrag | null)[] = [];
    const drag = createDragSender({ send: (value) => sent.push(value) });
    drag.move("pin-1", { lat: 37, lng: 127 });
    drag.move("pin-1", { lat: 37.1, lng: 127 });
    drag.move("pin-1", { lat: 37.2, lng: 127 });
    expect(sent).toEqual([{ pinId: "pin-1", lat: 37, lng: 127 }]);

    vi.advanceTimersByTime(50);
    expect(sent.at(-1)).toEqual({ pinId: "pin-1", lat: 37.2, lng: 127 });

    drag.move("pin-1", { lat: 37.3, lng: 127 });
    drag.end();
    vi.runAllTimers();
    expect(sent.at(-1)).toBeNull();
    expect(sent).not.toContainEqual({ pinId: "pin-1", lat: 37.3, lng: 127 });
  });

  it("보낸 적이 없으면 끝내도 아무것도 보내지 않는다", () => {
    const send = vi.fn();
    createDragSender({ send }).end();
    expect(send).not.toHaveBeenCalled();
  });
});
