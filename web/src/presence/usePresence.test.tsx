// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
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
  it("보는 영역과 내 커서를 필드마다 보내고, 치우면 커서를 비운다", () => {
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const map = createFakeMapView();
    const { unmount } = renderHook(() => useMapPresence(map, mine));

    const seen = () =>
      otherDevices(other.getStates(), other.clientID)[0]?.presence;
    expect(seen()?.viewport).toEqual(map.getCorners());

    map.container.dispatchEvent(
      new PointerEvent("pointermove", { clientX: 400, clientY: 300 }),
    );
    expect(seen()?.cursor).toMatchObject(map.getView().center);

    unmount();
    expect(seen()?.cursor).toBeNull();
    // 보는 영역은 그대로 둔다.
    expect(seen()?.viewport).toEqual(map.getCorners());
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
