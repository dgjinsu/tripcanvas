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
import { CHAT_STALE_MS } from "./chatExpiry";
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

  describe("커서 옆의 글(결정 0056)", () => {
    const say = (text: unknown) =>
      act(() => peer.setLocalStateField("chat", text));
    const said = () =>
      only().querySelector(".remote-cursor-chat")?.textContent ?? null;
    const log = () =>
      [...screen.getByRole("log").children].map((line) => line.textContent);

    it("이름표의 이름 아래에 보여 주고, 사라지면 지운다", () => {
      sendCursor(SEOUL_CITY_HALL);
      say("여기 어때?");
      expect(said()).toBe("여기 어때?");
      expect(only().classList).toContain("remote-cursor--chat");
      say(null);
      expect(only().textContent).toBe("민지");
      expect(only().classList).not.toContain("remote-cursor--chat");
    });

    it("글로만 넣고, 모양이 틀리거나 너무 긴 글은 그리지 않는다", () => {
      sendCursor(SEOUL_CITY_HALL);
      say("<img src=x onerror=alert(1)>");
      expect(only().querySelector("img")).toBeNull();
      expect(said()).toBe("<img src=x onerror=alert(1)>");
      for (const bad of [{ text: "x" }, 3, "", "  ", "가".repeat(81)]) {
        say(bad);
        expect(said()).toBeNull();
      }
    });

    it("커서가 비어도 글이 있는 동안에는 마지막 자리에 남긴다", () => {
      sendCursor(map.toLatLng({ x: 200, y: 100 }));
      say("여기 어때?");
      sendCursor(null);
      expect(said()).toBe("여기 어때?");
      expect(positionOf(only())?.x).toBeCloseTo(200, 3);
      say(null);
      expect(cursors()).toHaveLength(0);
      // 커서가 빈 뒤에 시작한 글도 마지막 자리에 보인다.
      say("잠깐만");
      expect(positionOf(only())?.x).toBeCloseTo(200, 3);
      act(() => leave(peer, [mine]));
      expect(cursors()).toHaveLength(0);
    });

    it("지웠다는 소식이 오지 않아도 오래된 글은 없앤다. 새 글은 다시 보인다", () => {
      sendCursor(SEOUL_CITY_HALL);
      say("끊기기 전");
      act(() => void vi.advanceTimersByTime(CHAT_STALE_MS - 1));
      expect(said()).toBe("끊기기 전");
      // 커서가 움직여도 글이 온 때부터 센다.
      sendCursor(map.toLatLng({ x: 100, y: 100 }));
      act(() => void vi.advanceTimersByTime(1));
      expect(said()).toBeNull();
      expect(cursors()).toHaveLength(1);
      say("다시 왔어");
      expect(said()).toBe("다시 왔어");
    });

    it("자리를 받은 적이 없는 기기의 글은 그리지 않는다", () => {
      say("어디게?");
      expect(cursors()).toHaveLength(0);
    });

    it("화면 밖 커서는 가장자리 이름표에 글을 붙인다", () => {
      sendCursor(map.toLatLng({ x: -500, y: 300 }));
      say("여기 어때?");
      frames();
      expect(only().classList).toContain("remote-cursor--edge");
      expect(said()).toBe("여기 어때?");
    });

    it("낭독기에는 멈춘 글만 한 번 알린다", () => {
      sendCursor(SEOUL_CITY_HALL);
      for (const text of ["여", "여기", "여기 어때?"]) {
        say(text);
        act(() => void vi.advanceTimersByTime(1000));
      }
      expect(log()).toEqual([]);
      act(() => void vi.advanceTimersByTime(500));
      expect(log()).toEqual(["민지: 여기 어때?"]);
      // 커서만 움직이면 다시 넣지 않는다.
      const [line] = screen.getByRole("log").children;
      sendCursor(map.toLatLng({ x: 100, y: 100 }));
      act(() => void vi.advanceTimersByTime(3000));
      expect([...screen.getByRole("log").children]).toEqual([line]);
      say(null);
      expect(log()).toEqual([]);
    });

    it("다 치기 전에 지운 글은 알리지 않는다", () => {
      say("비밀");
      act(() => void vi.advanceTimersByTime(500));
      say(null);
      act(() => void vi.advanceTimersByTime(5000));
      expect(log()).toEqual([]);
    });
  });

  it("치우면 커서를 지우고 프레임을 멈춘다", () => {
    sendCursor(SEOUL_CITY_HALL);
    const layer = screen.getByTestId("cursor-layer");
    cleanup();
    expect(layer.querySelectorAll(".remote-cursor")).toHaveLength(0);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(2);
  });
});
