// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeMapView, type FakeMapView } from "../test/fakeMapView";
import { MARKER_ATTRIBUTE, SEOUL_CITY_HALL } from "./mapView";
import {
  createPinLayer,
  LINKED_CLASS,
  type PinLayer,
  type PinLayerCallbacks,
} from "./pinMarkers";
import type { PinView } from "./pinView";

const center = SEOUL_CITY_HALL;

function pin(overrides: Partial<PinView> = {}): PinView {
  return {
    id: "p1",
    position: center,
    category: "food",
    label: "국제시장 · 2표",
    kind: "candidate",
    ...overrides,
  };
}

function fire(
  target: EventTarget,
  type: string,
  x: number,
  y: number,
  pointerId = 1,
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType: "mouse",
      button: 0,
      // 누르고 움직이는 동안은 왼쪽 버튼이 눌려 있다.
      buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0,
      clientX: x,
      clientY: y,
    }),
  );
}

describe("핀 층", () => {
  let map: FakeMapView;
  let callbacks: Required<PinLayerCallbacks>;
  let layer: PinLayer;

  const elementOf = (id: string) => {
    const element = map.container.querySelector<HTMLButtonElement>(
      `[data-pin-id="${id}"]`,
    );
    if (!element) {
      throw new Error(`핀 ${id}가 없다`);
    }
    return element;
  };
  const markerOf = (id: string) => {
    const marker = map.markers().find((m) => m.element === elementOf(id));
    if (!marker) {
      throw new Error(`마커 ${id}가 없다`);
    }
    return marker;
  };

  beforeEach(() => {
    map = createFakeMapView({ width: 800, height: 600 });
    document.body.appendChild(map.container);
    callbacks = {
      onSelect: vi.fn(),
      onDragStart: vi.fn(),
      onDragMove: vi.fn(),
      onDragEnd: vi.fn(() => true),
      onDragCancel: vi.fn(),
      onHover: vi.fn(),
    };
    layer = createPinLayer(map, () => callbacks);
  });

  afterEach(() => {
    layer.destroy();
    map.container.remove();
  });

  describe("모양", () => {
    it("후보는 회색 테두리 동그라미에 카테고리 아이콘과 이름표를 단다", () => {
      layer.update([pin()]);
      const element = elementOf("p1");
      expect(element.tagName).toBe("BUTTON");
      expect(element.classList).toContain("map-pin--candidate");
      expect(element.hasAttribute(MARKER_ATTRIBUTE)).toBe(true);
      expect(element.getAttribute("aria-label")).toBe("국제시장 · 2표");
      expect(
        element
          .querySelector(".map-pin-dot svg")
          ?.getAttribute("data-category"),
      ).toBe("food");
      expect(element.querySelector(".map-pin-label")?.textContent).toBe(
        "국제시장 · 2표",
      );
      expect(markerOf("p1").latlng).toEqual(center);
    });

    it("숙소도 동그라미에 집 아이콘이고, 이름은 이름표에만 있다", () => {
      for (const kind of ["lodging", "stay"] as const) {
        layer.update([
          pin({ kind, category: "lodging", label: "서면 역세권 호텔" }),
        ]);
        const element = elementOf("p1");
        expect(element.classList).toContain(`map-pin--${kind}`);
        const dot = element.querySelector(".map-pin-dot");
        expect(dot?.querySelector("svg")?.getAttribute("data-category")).toBe(
          "lodging",
        );
        expect(dot?.textContent).toBe("");
        expect(element.querySelector(".map-pin-label")?.textContent).toBe(
          "서면 역세권 호텔",
        );
      }
    });

    it("내가 카드를 연 핀에 이름표를 보이는 클래스를 단다", () => {
      layer.update([pin({ open: true })]);
      expect(elementOf("p1").classList).toContain("map-pin--open");
      layer.update([pin()]);
      expect(elementOf("p1").classList).not.toContain("map-pin--open");
    });

    it("미리보기, 흐림, 남이 고른 테두리를 클래스와 색으로 단다", () => {
      layer.update([
        pin({ kind: "preview", ghost: true, selectedColor: "#DB2777" }),
      ]);
      const element = elementOf("p1");
      expect(element.classList).toContain("map-pin--preview");
      expect(element.classList).toContain("map-pin--ghost");
      expect(element.classList).toContain("map-pin--selected");
      expect(element.style.getPropertyValue("--pin-ring")).toBe("#DB2777");

      layer.update([pin({ kind: "candidate" })]);
      expect(element.classList).not.toContain("map-pin--ghost");
      expect(element.classList).not.toContain("map-pin--selected");
      expect(element.style.getPropertyValue("--pin-ring")).toBe("");
    });

    it("미리보기는 눌러도 할 일이 없어 Tab과 낭독기가 건너뛴다. 핀이 되면 돌아온다", () => {
      layer.update([pin({ kind: "preview" })]);
      const element = elementOf("p1");
      expect(element.tabIndex).toBe(-1);
      expect(element.getAttribute("aria-hidden")).toBe("true");

      layer.update([pin({ kind: "candidate" })]);
      expect(element.tabIndex).toBe(0);
      expect(element.hasAttribute("aria-hidden")).toBe(false);
    });

    it("이름표 글은 HTML로 읽지 않는다", () => {
      layer.update([pin({ label: "<img src=x onerror=alert(1)>" })]);
      expect(elementOf("p1").querySelector("img")).toBeNull();
    });
  });

  describe("고치기", () => {
    it("모양이 같으면 요소를 그대로 두고 위치만 옮긴다", () => {
      layer.update([pin()]);
      const element = elementOf("p1");
      const dot = element.querySelector(".map-pin-dot");
      const moved = { lat: center.lat + 0.01, lng: center.lng };
      layer.update([pin({ position: moved })]);
      expect(elementOf("p1")).toBe(element);
      expect(element.querySelector(".map-pin-dot")).toBe(dot);
      expect(markerOf("p1").latlng).toEqual(moved);
    });

    it("빠진 핀은 지도에서 내린다", () => {
      layer.update([pin(), pin({ id: "p2" })]);
      expect(map.markers()).toHaveLength(2);
      layer.update([pin({ id: "p2" })]);
      expect(map.markers()).toHaveLength(1);
      expect(map.container.querySelector('[data-pin-id="p1"]')).toBeNull();
    });

    it("치우면 핀을 모두 내린다", () => {
      layer.update([pin(), pin({ id: "p2" })]);
      layer.destroy();
      expect(map.markers()).toHaveLength(0);
    });
  });

  describe("고르기", () => {
    it("핀을 누르면 onSelect를 부른다", () => {
      layer.update([pin()]);
      elementOf("p1").click();
      expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith("p1");
    });

    it("끌 수 없는 핀은 눌러도 지도 끌기를 막지 않는다", () => {
      layer.update([pin()]);
      fire(elementOf("p1"), "pointerdown", 400, 300);
      expect(map.setDraggable).not.toHaveBeenCalled();
    });
  });

  describe("끌기", () => {
    // 지도 가운데(400, 300)에 있는 핀을 (402, 305)에서 잡는다. 잡은 자리 차이는 (2, 5)다.
    const grab = { x: 402, y: 305 };

    beforeEach(() => {
      layer.update([pin({ draggable: true })]);
    });

    it("누르면 지도 끌기를 막고, 움직이면 핀 기준점의 위도·경도를 알린다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      expect(map.setDraggable).toHaveBeenLastCalledWith(false);

      fire(element, "pointermove", grab.x + 100, grab.y + 50);
      const expected = map.toLatLng({ x: 500, y: 350 });
      expect(callbacks.onDragStart).toHaveBeenCalledExactlyOnceWith("p1");
      expect(callbacks.onDragMove).toHaveBeenLastCalledWith("p1", expected);
      // 내 화면에서는 핀이 바로 따라온다.
      expect(markerOf("p1").latlng).toEqual(expected);
    });

    it("손을 떼면 onDragEnd를 한 번 부르고 지도 끌기를 돌려준다. 따라오는 click은 고르기가 아니다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 30, grab.y);
      fire(element, "pointermove", grab.x + 60, grab.y);
      fire(element, "pointerup", grab.x + 60, grab.y);
      element.click();

      expect(callbacks.onDragEnd).toHaveBeenCalledExactlyOnceWith(
        "p1",
        map.toLatLng({ x: 460, y: 300 }),
      );
      expect(map.draggable()).toBe(true);
      expect(callbacks.onSelect).not.toHaveBeenCalled();

      // 다음 누르기는 다시 고르기다.
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointerup", grab.x, grab.y);
      element.click();
      expect(callbacks.onSelect).toHaveBeenCalledExactlyOnceWith("p1");
    });

    it("조금 움직인 것은 끌기가 아니라 고르기다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 2, grab.y + 1);
      fire(element, "pointerup", grab.x + 2, grab.y + 1);
      element.click();
      expect(callbacks.onDragMove).not.toHaveBeenCalled();
      expect(callbacks.onDragEnd).not.toHaveBeenCalled();
      expect(callbacks.onSelect).toHaveBeenCalledOnce();
      expect(map.draggable()).toBe(true);
    });

    it("끄는 동안 문서 위치가 와도 내 핀은 포인터를 따른다. 손을 뗀 뒤 새 위치를 받는다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      const dragged = map.toLatLng({ x: 500, y: 300 });

      layer.update([pin({ draggable: true, label: "새 이름" })]);
      expect(markerOf("p1").latlng).toEqual(dragged);
      expect(element.getAttribute("aria-label")).toBe("새 이름");

      fire(element, "pointerup", grab.x + 100, grab.y);
      layer.update([
        pin({ draggable: true, label: "새 이름", position: dragged }),
      ]);
      expect(markerOf("p1").latlng).toEqual(dragged);
    });

    it("브라우저가 끌기를 취소하면 원래 자리로 돌아가고 onDragCancel을 부른다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      fire(element, "pointercancel", grab.x + 100, grab.y);
      expect(callbacks.onDragCancel).toHaveBeenCalledExactlyOnceWith("p1");
      expect(callbacks.onDragEnd).not.toHaveBeenCalled();
      expect(markerOf("p1").latlng).toEqual(center);
      expect(map.draggable()).toBe(true);
    });

    it("끄는 중에 핀이 지워지면 끌기를 취소한다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      layer.update([]);
      expect(callbacks.onDragCancel).toHaveBeenCalledExactlyOnceWith("p1");
      expect(map.draggable()).toBe(true);
      fire(element, "pointerup", grab.x + 100, grab.y);
      expect(callbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it("끄는 중에 끌 수 없게 바뀌면 끌기를 취소하고 문서 위치로 돌아간다. 그 뒤 손을 떼도 고르기가 아니다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      layer.update([pin({ draggable: false })]);
      expect(callbacks.onDragCancel).toHaveBeenCalledOnce();
      expect(markerOf("p1").latlng).toEqual(center);
      expect(map.draggable()).toBe(true);

      fire(element, "pointerup", grab.x + 100, grab.y);
      element.click();
      expect(callbacks.onSelect).not.toHaveBeenCalled();
      expect(callbacks.onDragEnd).not.toHaveBeenCalled();
    });

    it("누르고만 있는 동안 온 문서 위치를 따르고, 손을 떼도 그 자리에 있다", () => {
      const element = elementOf("p1");
      const remote = { lat: center.lat + 0.01, lng: center.lng };
      fire(element, "pointerdown", grab.x, grab.y);
      layer.update([pin({ draggable: true, position: remote })]);
      expect(markerOf("p1").latlng).toEqual(remote);
      fire(element, "pointerup", grab.x, grab.y);
      element.click();
      expect(markerOf("p1").latlng).toEqual(remote);
      expect(callbacks.onSelect).toHaveBeenCalledOnce();
    });

    it("끄는 동안 온 문서 위치는 끌기를 취소하면 그 자리로 돌아간다", () => {
      const element = elementOf("p1");
      const remote = { lat: center.lat + 0.01, lng: center.lng };
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      layer.update([pin({ draggable: true, position: remote })]);
      fire(element, "pointercancel", grab.x + 100, grab.y);
      expect(markerOf("p1").latlng).toEqual(remote);
    });

    it("onDragEnd가 쓰지 않았다(false)고 하면 문서 위치로 바로 돌아간다", () => {
      callbacks.onDragEnd = vi.fn(() => false);
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      fire(element, "pointerup", grab.x + 100, grab.y);
      expect(callbacks.onDragEnd).toHaveBeenCalledOnce();
      expect(markerOf("p1").latlng).toEqual(center);
    });

    it("onDragEnd가 true를 돌려주지 않아도 문서 위치로 돌아간다", () => {
      // 타입을 거치지 않은 콜백도 핀을 문서에 없는 자리에 두지 않는다.
      callbacks.onDragEnd = vi.fn(() => undefined as unknown as boolean);
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      fire(element, "pointerup", grab.x + 100, grab.y);
      expect(markerOf("p1").latlng).toEqual(center);
    });

    it("포인터 잡기를 잃으면 끌기를 취소한다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      fire(element, "lostpointercapture", grab.x + 100, grab.y);
      expect(callbacks.onDragCancel).toHaveBeenCalledExactlyOnceWith("p1");
      expect(map.draggable()).toBe(true);
      expect(markerOf("p1").latlng).toEqual(center);
    });

    it("떼는 것을 놓친 뒤 버튼 없이 지나가는 포인터로는 끌지 않는다", () => {
      const element = elementOf("p1");
      fire(element, "pointerdown", grab.x, grab.y);
      fire(element, "pointermove", grab.x + 100, grab.y);
      element.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          pointerType: "mouse",
          buttons: 0,
          clientX: grab.x + 200,
          clientY: grab.y,
        }),
      );
      expect(callbacks.onDragMove).toHaveBeenCalledOnce();
      expect(callbacks.onDragCancel).toHaveBeenCalledOnce();
      expect(map.draggable()).toBe(true);
      expect(markerOf("p1").latlng).toEqual(center);
    });

    it("다른 포인터나 오른쪽 버튼은 끌기를 시작하지 않는다", () => {
      const element = elementOf("p1");
      element.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          pointerType: "mouse",
          button: 2,
          clientX: grab.x,
          clientY: grab.y,
        }),
      );
      expect(map.setDraggable).not.toHaveBeenCalled();

      fire(element, "pointerdown", grab.x, grab.y, 1);
      fire(element, "pointermove", grab.x + 100, grab.y, 2);
      expect(callbacks.onDragMove).not.toHaveBeenCalled();
    });
  });

  describe("목록과 잇기 (결정 0073)", () => {
    const hover = (element: HTMLElement, type: string, pointerType = "mouse") =>
      element.dispatchEvent(new PointerEvent(type, { pointerType }));

    it("이어 보이는 핀에만 클래스를 붙이고, 모양을 다시 그려도 지킨다", () => {
      layer.update([pin(), pin({ id: "p2" })]);
      layer.setLinked("p2");
      expect(elementOf("p2").classList).toContain(LINKED_CLASS);
      expect(elementOf("p1").classList).not.toContain(LINKED_CLASS);

      layer.update([pin(), pin({ id: "p2", label: "새 이름" })]);
      expect(elementOf("p2").classList).toContain(LINKED_CLASS);

      layer.setLinked("p1");
      expect(elementOf("p1").classList).toContain(LINKED_CLASS);
      expect(elementOf("p2").classList).not.toContain(LINKED_CLASS);

      layer.setLinked(null);
      expect(elementOf("p1").classList).not.toContain(LINKED_CLASS);
    });

    it("아직 없는 핀을 이으면 그 핀이 생길 때 붙인다", () => {
      layer.setLinked("p3");
      layer.update([pin({ id: "p3" })]);
      expect(elementOf("p3").classList).toContain(LINKED_CLASS);
    });

    it("마우스를 올리고 내리면 알린다. 손가락은 알리지 않는다", () => {
      layer.update([pin()]);
      const element = elementOf("p1");
      hover(element, "pointerenter", "touch");
      expect(callbacks.onHover).not.toHaveBeenCalled();

      hover(element, "pointerenter");
      expect(callbacks.onHover).toHaveBeenLastCalledWith("p1", true);
      hover(element, "pointerleave");
      expect(callbacks.onHover).toHaveBeenLastCalledWith("p1", false);
      expect(callbacks.onHover).toHaveBeenCalledTimes(2);
    });

    it("올린 채로 핀이 사라지면 벗어난 것으로 알린다", () => {
      layer.update([pin()]);
      hover(elementOf("p1"), "pointerenter");
      layer.update([]);
      expect(callbacks.onHover).toHaveBeenLastCalledWith("p1", false);
    });
  });
});
