// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  type Awareness,
} from "y-protocols/awareness";
import { SEOUL_CITY_HALL, type LatLng } from "../map/mapView";
import {
  createAwarenessGroup,
  destroyAwareness,
  leave,
} from "../test/awarenessPair";
import { createFakeMapView, type FakeMapView } from "../test/fakeMapView";
import { setPresenceField } from "./awareness";
import { CursorLayer } from "./CursorLayer";

const minji = { id: "p-minji", nickname: "민지", color: "#DB2777" };
const me = { id: "p-me", nickname: "나", color: "#2563EB" };

describe("CursorLayer", () => {
  let map: FakeMapView;
  let mine: Awareness;
  let peer: Awareness;

  const frames = (count = 1) =>
    act(() => {
      vi.advanceTimersByTime(16 * count);
    });
  const cursors = () => [
    ...screen
      .getByTestId("cursor-layer")
      .querySelectorAll<HTMLButtonElement>(".remote-cursor"),
  ];
  const only = () => {
    const [cursor, ...rest] = cursors();
    expect(rest).toHaveLength(0);
    if (!cursor) {
      throw new Error("커서가 없다");
    }
    return cursor;
  };
  const positionOf = (element: HTMLElement) => {
    const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(
      element.style.transform,
    );
    return match ? { x: Number(match[1]), y: Number(match[2]) } : null;
  };
  const sendCursor = (latlng: LatLng | null) =>
    act(() =>
      setPresenceField(peer, "cursor", latlng && { ...latlng, t: Date.now() }),
    );

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
        "performance",
        "requestAnimationFrame",
        "cancelAnimationFrame",
      ],
    });
    map = createFakeMapView({ width: 800, height: 600 });
    [mine, peer] = createAwarenessGroup(2) as [Awareness, Awareness];
    setPresenceField(mine, "participant", me);
    setPresenceField(peer, "participant", minji);
    render(<CursorLayer map={map} awareness={mine} />);
  });

  afterEach(() => {
    cleanup();
    destroyAwareness(mine, peer);
    vi.useRealTimers();
  });

  it("남의 커서를 내 지도의 그 장소에 참여자 색 이름표로 그린다", () => {
    sendCursor(SEOUL_CITY_HALL);
    const cursor = only();
    expect(cursor.textContent).toBe("민지");
    expect(cursor.style.getPropertyValue("--cursor-color")).toBe("#DB2777");
    expect(positionOf(cursor)).toEqual({ x: 400, y: 300 });
    // 화면 안 커서는 지도 조작을 막지 않는다.
    expect(cursor.classList).not.toContain("remote-cursor--edge");
    expect(cursor.getAttribute("aria-hidden")).toBe("true");
  });

  it("내 커서와 참여자를 모르는 기기의 커서는 그리지 않는다", () => {
    act(() => setPresenceField(mine, "cursor", { ...SEOUL_CITY_HALL, t: 1 }));
    act(() => peer.setLocalState({ cursor: { ...SEOUL_CITY_HALL, t: 1 } }));
    expect(cursors()).toHaveLength(0);
  });

  it("지도가 움직이면 다음 프레임에 같은 장소로 다시 놓는다", () => {
    sendCursor(SEOUL_CITY_HALL);
    const point = map.toPoint(SEOUL_CITY_HALL);
    act(() =>
      map.moveTo({
        lat: SEOUL_CITY_HALL.lat + 0.5,
        lng: SEOUL_CITY_HALL.lng - 0.5,
      }),
    );
    frames();
    const moved = map.toPoint(SEOUL_CITY_HALL);
    expect(moved.y).toBeGreaterThan(point.y + 50);
    const drawn = positionOf(only());
    expect(drawn?.x).toBeCloseTo(moved.x, 2);
    expect(drawn?.y).toBeCloseTo(moved.y, 2);
  });

  it("새 위치로 바로 뛰지 않고 위도·경도 공간에서 따라간다", () => {
    sendCursor(SEOUL_CITY_HALL);
    const target = map.toLatLng({ x: 600, y: 300 });
    sendCursor(target);
    frames();
    const halfway = positionOf(only());
    expect(halfway?.x).toBeGreaterThan(400);
    expect(halfway?.x).toBeLessThan(600);
    frames(60);
    expect(positionOf(only())?.x).toBeCloseTo(600, 3);
  });

  it("화면 밖 커서는 가장자리에 붙고, 누르면 그곳으로 지도를 옮긴다", () => {
    const far = map.toLatLng({ x: -500, y: 300 });
    sendCursor(far);
    frames();
    const cursor = only();
    expect(cursor.classList).toContain("remote-cursor--edge");
    expect(cursor.tabIndex).toBe(0);
    expect(cursor.getAttribute("aria-hidden")).toBe("false");
    expect(positionOf(cursor)).toEqual({ x: 18, y: 300 });
    expect(cursor.style.getPropertyValue("--angle")).toBe(`${Math.PI}rad`);

    act(() => cursor.click());
    expect(map.panTo).toHaveBeenCalledExactlyOnceWith(far);
    frames();
    expect(cursor.classList).not.toContain("remote-cursor--edge");
  });

  it("가장자리 여백을 지도 크기로 정해 떠 있는 것을 비켜 붙인다", () => {
    cleanup();
    const insets = vi.fn(({ height }: { height: number }) => ({
      top: 90,
      right: 18,
      bottom: height - 200,
      left: 18,
    }));
    render(<CursorLayer map={map} awareness={mine} insets={insets} />);
    sendCursor(map.toLatLng({ x: 400, y: -500 }));
    frames();
    expect(positionOf(only())).toEqual({ x: 400, y: 90 });

    sendCursor(map.toLatLng({ x: 400, y: 2000 }));
    frames(60);
    expect(positionOf(only())).toEqual({ x: 400, y: 200 });
    expect(insets).toHaveBeenCalledWith({ width: 800, height: 600 });
  });

  it("이름표를 둘 자리가 없으면 화면 밖 커서만 감추고, 자리가 나면 다시 보인다", () => {
    cleanup();
    let room = false;
    const insets = () =>
      room ? { top: 90, right: 18, bottom: 200, left: 18 } : null;
    render(<CursorLayer map={map} awareness={mine} insets={insets} />);
    sendCursor(map.toLatLng({ x: 400, y: -500 }));
    expect(only().style.visibility).toBe("hidden");
    room = true;
    frames();
    expect(only().style.visibility).toBe("");

    room = false;
    sendCursor(map.toLatLng({ x: 400, y: 300 }));
    frames(60);
    expect(only().style.visibility).toBe("");
  });

  it("화면 안 커서는 눌러도 지도를 옮기지 않는다", () => {
    sendCursor(SEOUL_CITY_HALL);
    act(() => only().click());
    expect(map.panTo).not.toHaveBeenCalled();
  });

  it("커서가 null이 되거나 그 기기가 나가면 지운다", () => {
    sendCursor(SEOUL_CITY_HALL);
    sendCursor(null);
    expect(cursors()).toHaveLength(0);

    sendCursor(SEOUL_CITY_HALL);
    act(() => leave(peer, [mine]));
    expect(cursors()).toHaveLength(0);
  });

  it("같은 참여자의 다른 기기 커서는 따로 그린다", () => {
    const [phone] = createAwarenessGroup(1) as [Awareness];
    setPresenceField(phone, "participant", minji);
    setPresenceField(phone, "cursor", { ...SEOUL_CITY_HALL, t: 1 });
    // phone은 그룹 밖이라 내 기기에 직접 넘긴다.
    act(() =>
      applyAwarenessUpdate(
        mine,
        encodeAwarenessUpdate(phone, [phone.clientID]),
        "remote",
      ),
    );
    sendCursor(map.toLatLng({ x: 100, y: 100 }));
    expect(cursors().map((c) => c.textContent)).toEqual(["민지", "민지"]);
    destroyAwareness(phone);
  });

  it("치우면 커서를 지우고 프레임을 멈춘다", () => {
    sendCursor(SEOUL_CITY_HALL);
    const layer = screen.getByTestId("cursor-layer");
    cleanup();
    expect(layer.querySelectorAll(".remote-cursor")).toHaveLength(0);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2);
  });
});
