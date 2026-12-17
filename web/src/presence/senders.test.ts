// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Awareness } from "y-protocols/awareness";
import type { LatLng } from "../map/mapView";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { createFakeMapView, type FakeMapView } from "../test/fakeMapView";
import { setPresenceFields } from "./awareness";
import {
  pinDragHandlers,
  startLocalPointer,
  type DragPresence,
  type LocalPointer,
  type PointerFields,
} from "./senders";

function move(map: FakeMapView, x: number, y: number) {
  // 지도 라이브러리 안쪽 요소에서 일어난 움직임도 받는다.
  const inner = map.container.firstElementChild ?? map.container;
  inner.dispatchEvent(
    new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y }),
  );
}

function leaveMap(map: FakeMapView) {
  map.container.dispatchEvent(new PointerEvent("pointerleave"));
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("내 포인터 보내기", () => {
  let map: FakeMapView;
  let sent: PointerFields[];
  let pointer: LocalPointer;

  const cursorAt = (x: number, y: number) => ({
    ...map.toLatLng({ x, y }),
    t: 1234,
  });

  beforeEach(() => {
    vi.useFakeTimers();
    map = createFakeMapView({ width: 800, height: 600 });
    map.container.appendChild(document.createElement("div"));
    document.body.appendChild(map.container);
    sent = [];
    pointer = startLocalPointer({
      map,
      send: (fields) => sent.push(fields),
      now: () => 1234,
    });
  });

  afterEach(() => {
    pointer.stop();
    map.container.remove();
    setVisibility("visible");
    vi.useRealTimers();
  });

  describe("커서", () => {
    it("포인터 아래 위도·경도와 보낸 시각을 보낸다. 화면 픽셀은 보내지 않는다", () => {
      move(map, 500, 200);
      expect(sent).toEqual([{ cursor: cursorAt(500, 200) }]);
    });

    it("초당 20번까지만 보내고 멈춘 자리는 꼭 보낸다", () => {
      for (let i = 0; i < 120; i += 1) {
        move(map, i, i);
        vi.advanceTimersByTime(1000 / 120);
      }
      vi.runAllTimers();
      expect(sent.length).toBeLessThanOrEqual(21);
      expect(sent.at(-1)).toEqual({ cursor: cursorAt(119, 119) });
    });

    it("지도가 움직이면 포인터가 가만히 있어도 그 아래 장소를 다시 보낸다", () => {
      move(map, 400, 300);
      vi.advanceTimersByTime(100);
      const busan: LatLng = { lat: 35.1, lng: 129.04 };
      map.moveTo(busan, 5);
      vi.runAllTimers();
      expect(sent.at(-1)).toEqual({ cursor: { ...busan, t: 1234 } });
    });

    it("포인터가 없으면 지도가 움직여도 보내지 않는다", () => {
      map.moveTo({ lat: 35, lng: 129 });
      vi.runAllTimers();
      expect(sent).toEqual([]);
    });

    it("지도를 떠나면 null을 보낸다. 기다리던 위치는 보내지 않는다", () => {
      move(map, 10, 10);
      move(map, 20, 20);
      leaveMap(map);
      vi.runAllTimers();
      expect(sent).toEqual([{ cursor: cursorAt(10, 10) }, { cursor: null }]);
    });

    it("떠났다가 곧 돌아오면 null을 보내지 않는다. 깜빡이지 않는다", () => {
      move(map, 10, 10);
      leaveMap(map);
      move(map, 30, 30);
      vi.runAllTimers();
      expect(sent).toEqual([
        { cursor: cursorAt(10, 10) },
        { cursor: cursorAt(30, 30) },
      ]);
    });

    it("들어갔다 나갔다를 되풀이해도 초당 20번을 넘지 않는다", () => {
      for (let i = 0; i < 100; i += 1) {
        move(map, 10, 10);
        leaveMap(map);
        vi.advanceTimersByTime(10);
      }
      vi.runAllTimers();
      expect(sent.length).toBeLessThanOrEqual(21);
      expect(sent.at(-1)).toEqual({ cursor: null });
    });

    it("보낸 적이 없으면 떠나도 null을 보내지 않는다", () => {
      leaveMap(map);
      vi.runAllTimers();
      expect(sent).toEqual([]);
    });

    it("탭이 가려지면 기다리지 않고 바로 null을 보낸다", () => {
      move(map, 10, 10);
      move(map, 20, 20);
      setVisibility("hidden");
      expect(sent).toEqual([{ cursor: cursorAt(10, 10) }, { cursor: null }]);
    });

    it("area를 주면 지도 위 층에 올라가도 떠난 것으로 보지 않는다", () => {
      pointer.stop();
      sent = [];
      // 지도 상자와 커서 층을 감싼 상자. 가장자리 커서 이름표는 지도 상자 밖이다.
      const area = document.createElement("div");
      const edgeTag = document.createElement("button");
      document.body.appendChild(area);
      area.append(map.container, edgeTag);
      pointer = startLocalPointer({
        map,
        area,
        send: (fields) => sent.push(fields),
        now: () => 1234,
      });

      move(map, 10, 10);
      // 이름표 위로 올라간다. 지도 상자는 떠났지만 area 안이다.
      map.container.dispatchEvent(new PointerEvent("pointerleave"));
      edgeTag.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: 790,
          clientY: 300,
        }),
      );
      vi.advanceTimersByTime(1000);
      expect(sent).toEqual([
        { cursor: cursorAt(10, 10) },
        { cursor: cursorAt(790, 300) },
      ]);

      // area를 떠나면 null이다.
      area.dispatchEvent(new PointerEvent("pointerleave"));
      vi.advanceTimersByTime(1000);
      expect(sent.at(-1)).toEqual({ cursor: null });
      area.remove();
    });

    it("끄면 바로 null을 보내고 더는 보내지 않는다", () => {
      move(map, 10, 10);
      const first = { cursor: cursorAt(10, 10) };
      pointer.stop();
      move(map, 30, 30);
      map.moveTo({ lat: 35, lng: 129 });
      pointer.move("pin-1", { lat: 1, lng: 1 });
      vi.runAllTimers();
      expect(sent).toEqual([first, { cursor: null }]);
    });
  });

  describe("끄는 핀 위치", () => {
    it("커서와 같은 제한기로 바뀐 것만 한 번에 보낸다", () => {
      move(map, 400, 300);
      pointer.move("pin-1", { lat: 37, lng: 127 });
      move(map, 410, 300);
      pointer.move("pin-1", { lat: 37.1, lng: 127 });
      expect(sent).toHaveLength(1);
      vi.advanceTimersByTime(50);
      expect(sent).toEqual([
        { cursor: cursorAt(400, 300) },
        {
          cursor: cursorAt(410, 300),
          drag: { pinId: "pin-1", lat: 37.1, lng: 127 },
        },
      ]);
    });

    it("끝내면 기다리던 위치를 버리고 null을 보낸다", () => {
      pointer.move("pin-1", { lat: 37, lng: 127 });
      pointer.move("pin-1", { lat: 37.3, lng: 127 });
      pointer.end();
      vi.runAllTimers();
      expect(sent).toEqual([
        { drag: { pinId: "pin-1", lat: 37, lng: 127 } },
        { drag: null },
      ]);
    });

    it("탭이 가려진 뒤 끝내면 타이머를 기다리지 않고 바로 null을 보낸다", () => {
      // 앱을 바꾸면 가려짐이 먼저 오고 끌기 취소가 뒤에 온다.
      pointer.move("pin-1", { lat: 37, lng: 127 });
      pointer.move("pin-1", { lat: 37.3, lng: 127 });
      setVisibility("hidden");
      expect(sent.at(-1)).toEqual({
        drag: { pinId: "pin-1", lat: 37.3, lng: 127 },
      });
      pointer.end();
      expect(sent.at(-1)).toEqual({ drag: null });
    });

    it("보낸 적이 없으면 끝내도 아무것도 보내지 않는다", () => {
      pointer.end();
      vi.runAllTimers();
      expect(sent).toEqual([]);
    });

    it("끄는 중에 끄면 커서와 drag를 바로 null로 보낸다", () => {
      move(map, 10, 10);
      pointer.move("pin-1", { lat: 37, lng: 127 });
      vi.advanceTimersByTime(50);
      pointer.stop();
      expect(sent.at(-1)).toEqual({ cursor: null, drag: null });
    });

    it("아직 보내지 않은 drag는 끌 때 null로 보내지 않는다", () => {
      move(map, 10, 10);
      pointer.move("pin-1", { lat: 37, lng: 127 });
      pointer.stop();
      expect(sent).toEqual([{ cursor: cursorAt(10, 10) }, { cursor: null }]);
    });
  });
});

describe("커서 옆의 글 보내기(결정 0056)", () => {
  let map: FakeMapView;
  let sent: PointerFields[];
  let pointer: LocalPointer;

  beforeEach(() => {
    vi.useFakeTimers();
    map = createFakeMapView({ width: 800, height: 600 });
    sent = [];
    pointer = startLocalPointer({ map, send: (fields) => sent.push(fields) });
  });

  afterEach(() => {
    pointer.stop();
    setVisibility("visible");
    vi.useRealTimers();
  });

  it("커서와 같은 제한기로 보낸다. 합쳐 초당 20번을 넘지 않고 마지막 글은 꼭 보낸다", () => {
    for (let i = 0; i < 100; i += 1) {
      move(map, i, i);
      pointer.say(`글 ${i}`);
      vi.advanceTimersByTime(10);
    }
    vi.runAllTimers();
    expect(sent.length).toBeLessThanOrEqual(21);
    expect(sent.at(-1)).toMatchObject({ chat: "글 99" });
  });

  it("바뀌지 않은 글은 커서와 함께 다시 담지 않는다", () => {
    pointer.say("안녕");
    vi.runAllTimers();
    pointer.say("안녕");
    vi.runAllTimers();
    move(map, 10, 10);
    vi.runAllTimers();
    expect(sent).toHaveLength(2);
    expect(sent[1]).not.toHaveProperty("chat");
  });

  it("커서를 쉬는 동안 글을 보내도 커서는 나가지 않는다(결정 0048)", () => {
    move(map, 100, 100);
    vi.runAllTimers();
    pointer.rest();
    map.moveTo({ lat: 35.1, lng: 129.04 }, 3);
    vi.runAllTimers();
    sent.length = 0;
    pointer.say("여기 어때?");
    vi.runAllTimers();
    expect(sent).toEqual([{ chat: "여기 어때?" }]);
    // 화면은 입력칸을 포인터 옆에 둘 수 있다.
    expect(pointer.at()).toEqual({ x: 100, y: 100 });
  });

  it("포인터가 지도를 떠나면 자리가 없고, 글은 남는다", () => {
    expect(pointer.at()).toBeNull();
    move(map, 100, 100);
    pointer.say("안녕");
    leaveMap(map);
    vi.runAllTimers();
    expect(pointer.at()).toBeNull();
    expect(sent.at(-1)).toEqual({ cursor: null, chat: "안녕" });
  });

  it("탭이 가려지거나 끄면 타이머를 기다리지 않고 글을 지운다", () => {
    move(map, 100, 100);
    pointer.say("안녕");
    vi.runAllTimers();
    setVisibility("hidden");
    expect(sent.at(-1)).toEqual({ cursor: null, chat: null });

    setVisibility("visible");
    pointer.say("또 안녕");
    vi.runAllTimers();
    pointer.stop();
    expect(sent.at(-1)).toEqual({ chat: null });
    pointer.say("끈 뒤");
    vi.runAllTimers();
    expect(sent.at(-1)).toEqual({ chat: null });
  });
});

describe("기기 한 대가 보내는 횟수", () => {
  let group: Awareness[] = [];

  afterEach(() => {
    destroyAwareness(...group);
    group = [];
    vi.useRealTimers();
  });

  it("핀을 1초 끄는 동안 커서와 위치를 합쳐 초당 20번을 넘지 않는다", () => {
    vi.useFakeTimers();
    group = createAwarenessGroup(2);
    const [mine, other] = group as [Awareness, Awareness];
    const map = createFakeMapView();
    const pointer = startLocalPointer({
      map,
      send: (fields) => setPresenceFields(mine, fields),
    });
    const updates = vi.fn();
    other.on("update", updates);

    for (let i = 0; i < 120; i += 1) {
      move(map, 400 + i, 300);
      pointer.move("pin-1", map.toLatLng({ x: 400 + i, y: 300 }));
      vi.advanceTimersByTime(1000 / 120);
    }
    pointer.end();
    // Awareness의 주기 타이머가 있어 runAllTimers 대신 시간을 넘긴다.
    vi.advanceTimersByTime(100);
    expect(updates.mock.calls.length).toBeLessThanOrEqual(22);
    expect(other.getStates().get(mine.clientID)?.drag).toBeNull();
    pointer.stop();
  });
});

describe("pinDragHandlers", () => {
  const latlng = { lat: 37, lng: 127 };

  function setup(written: boolean) {
    const order: string[] = [];
    const drag: DragPresence = {
      move: vi.fn(() => order.push("move")),
      end: vi.fn(() => order.push("end")),
    };
    const commit = vi.fn(() => {
      order.push("commit");
      return written;
    });
    return { order, drag, commit, handlers: pinDragHandlers(drag, commit) };
  }

  it("손을 떼면 문서에 먼저 쓰고 그다음 drag를 비운다", () => {
    const { order, commit, handlers } = setup(true);
    handlers.onDragMove("pin-1", latlng);
    expect(handlers.onDragEnd("pin-1", latlng)).toBe(true);
    expect(order).toEqual(["move", "commit", "end"]);
    expect(commit).toHaveBeenCalledWith("pin-1", latlng);
  });

  it("쓰지 못했으면 false를 돌려준다. drag는 그래도 비운다", () => {
    const { order, handlers } = setup(false);
    expect(handlers.onDragEnd("pin-1", latlng)).toBe(false);
    expect(order).toEqual(["commit", "end"]);
  });

  it("쓰다가 예외가 나도 drag를 비운다", () => {
    const { order, drag } = setup(true);
    const failing = pinDragHandlers(drag, () => {
      order.push("commit");
      throw new Error("관찰자 오류");
    });
    expect(() => failing.onDragEnd("pin-1", latlng)).toThrow("관찰자 오류");
    expect(order).toEqual(["commit", "end"]);
  });

  it("취소하면 문서에 쓰지 않고 drag만 비운다", () => {
    const { order, handlers } = setup(true);
    handlers.onDragCancel("pin-1");
    expect(order).toEqual(["end"]);
  });
});
