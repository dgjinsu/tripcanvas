// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import { MAP_AREA_ATTRIBUTE } from "../map/mapView";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { createFakeMapView } from "../test/fakeMapView";
import { otherDevices } from "./awareness";
import { useMapPresence } from "./usePresence";

let group: Awareness[] = [];

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  destroyAwareness(...group);
  group = [];
  vi.useRealTimers();
});

describe("useMapPresence", () => {
  it("내 커서를 보내고, 치우면 커서를 비운다. 보는 영역은 보내지 않는다(결정 0019)", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const map = createFakeMapView();
    const { unmount } = renderHook(() => useMapPresence(map, mine));

    const seen = () =>
      otherDevices(other.getStates(), other.clientID)[0]?.presence;

    map.container.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 400, clientY: 300 }),
    );
    expect(seen()?.cursor).toMatchObject(map.getView().center);
    expect(seen()?.viewport).toBeNull();

    map.panTo({ lat: 35.1, lng: 129.04 });
    vi.advanceTimersByTime(1000);
    expect(seen()?.viewport).toBeNull();

    unmount();
    expect(seen()?.cursor).toBeNull();
  });

  it("MapCanvas 상자 안이면 지도 위 층에 올라가도 커서를 비우지 않는다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const map = createFakeMapView();
    const area = document.createElement("div");
    area.setAttribute(MAP_AREA_ATTRIBUTE, "");
    const edgeTag = document.createElement("button");
    area.append(map.container, edgeTag);
    document.body.appendChild(area);
    renderHook(() => useMapPresence(map, mine));
    const seen = () =>
      otherDevices(other.getStates(), other.clientID)[0]?.presence;

    map.container.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 400, clientY: 300 }),
    );
    map.container.dispatchEvent(new PointerEvent("pointerleave"));
    edgeTag.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 410, clientY: 300 }),
    );
    vi.advanceTimersByTime(100);
    expect(seen()?.cursor).toMatchObject(map.toLatLng({ x: 410, y: 300 }));

    area.dispatchEvent(new PointerEvent("pointerleave"));
    vi.advanceTimersByTime(100);
    expect(seen()?.cursor).toBeNull();
    area.remove();
  });

  it("지도나 접속 상태가 없으면 아무것도 보내지 않는다", () => {
    group = createAwarenessGroup(1);
    const [mine] = group as [Awareness];
    const updates = vi.fn();
    mine.on("update", updates);
    renderHook(() => useMapPresence(null, mine));
    renderHook(() => useMapPresence(createFakeMapView(), null));
    expect(updates).not.toHaveBeenCalled();
  });

  it("돌려준 값으로 끄는 핀 위치를 보내고, 렌더가 바뀌어도 같은 값이다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const map = createFakeMapView();
    const { result, rerender, unmount } = renderHook(() =>
      useMapPresence(map, mine),
    );
    const drag = result.current;
    rerender();
    expect(result.current).toBe(drag);

    const seen = () =>
      otherDevices(other.getStates(), other.clientID)[0]?.presence;
    drag.move("pin-1", { lat: 37, lng: 127 });
    expect(seen()?.drag).toEqual({ pinId: "pin-1", lat: 37, lng: 127 });

    // 치우면 끄던 위치도 비운다.
    unmount();
    expect(seen()?.drag).toBeNull();
    // 치운 뒤에 불러도 아무 일이 없다.
    drag.move("pin-1", { lat: 1, lng: 1 });
    expect(seen()?.drag).toBeNull();
  });
});
