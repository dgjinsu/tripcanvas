// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeMapView } from "../test/fakeMapView";
import { CategoryIcon } from "./CategoryIcon";
import { SEOUL_CITY_HALL } from "./mapView";
import { createCategoryIcon, PIN_CATEGORIES } from "./pinIcons";
import { PinLayer } from "./PinLayer";
import type { PinView } from "./pinView";

afterEach(cleanup);

const pin: PinView = {
  id: "p1",
  position: SEOUL_CITY_HALL,
  category: "cafe",
  label: "전포 카페거리",
  kind: "candidate",
};

describe("PinLayer", () => {
  it("핀을 지도 어댑터에 얹고, 바뀐 콜백을 부르고, 치우면 내린다", () => {
    const map = createFakeMapView();
    const first = vi.fn();
    const second = vi.fn();
    const { rerender, unmount } = render(
      <PinLayer map={map} pins={[pin]} onSelect={first} />,
    );
    expect(map.markers()).toHaveLength(1);

    rerender(
      <PinLayer
        map={map}
        pins={[pin, { ...pin, id: "p2" }]}
        onSelect={second}
      />,
    );
    expect(map.markers()).toHaveLength(2);
    map.markers()[0]?.element.click();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("p1");

    unmount();
    expect(map.markers()).toHaveLength(0);
  });
});

describe("PinLayer 묶음 (결정 0074)", () => {
  /** 레벨 7에서 1px은 0.0064도다 */
  const PX = 0.0064;
  const near = (id: string, dx: number, more: Partial<PinView> = {}) => ({
    ...pin,
    id,
    position: {
      lat: SEOUL_CITY_HALL.lat,
      lng: SEOUL_CITY_HALL.lng + dx * PX,
    },
    clusterable: true,
    ...more,
  });
  const pinIds = (map: ReturnType<typeof createFakeMapView>) =>
    map
      .markers()
      .map((m) => m.element.dataset.pinId)
      .filter(Boolean);
  const clusterTexts = (map: ReturnType<typeof createFakeMapView>) =>
    map
      .markers()
      .filter((m) => m.element.classList.contains("map-cluster"))
      .map((m) => m.element.textContent);

  it("겹치는 후보를 숫자 동그라미로 묶고, 누르면 묶인 핀을 넘긴다", () => {
    const map = createFakeMapView();
    const onOpenCluster = vi.fn();
    const pins = [
      near("a", 0),
      near("b", 10),
      near("c", 20),
      near("stop", 5, { kind: "stop", clusterable: undefined }),
      near("far", 200),
    ];
    render(<PinLayer map={map} pins={pins} onOpenCluster={onOpenCluster} />);
    expect(pinIds(map)).toEqual(["stop", "far"]);
    expect(clusterTexts(map)).toEqual(["3"]);
    const button = map
      .markers()
      .find((m) => m.element.classList.contains("map-cluster"))?.element;
    expect(button?.getAttribute("aria-label")).toBe(
      "가까운 장소 3 곳, 눌러서 크게 보기",
    );
    button?.click();
    expect(onOpenCluster).toHaveBeenCalledWith(
      expect.objectContaining({ ids: ["a", "b", "c"] }),
    );
  });

  it("onOpenCluster가 없으면(Day를 골랐을 때) 묶지 않는다", () => {
    const map = createFakeMapView();
    render(<PinLayer map={map} pins={[near("a", 0), near("b", 10)]} />);
    expect(pinIds(map)).toEqual(["a", "b"]);
    expect(clusterTexts(map)).toEqual([]);
  });

  it("확대하면 다시 세고 풀린 핀을 그린다. 끌기만 하면 마커를 고치지 않는다", () => {
    const map = createFakeMapView();
    const pins = [near("a", 0), near("b", 20)];
    render(<PinLayer map={map} pins={pins} onOpenCluster={() => undefined} />);
    expect(clusterTexts(map)).toEqual(["2"]);
    const before = map.markers();
    const addMarker = vi.spyOn(map, "addMarker");

    act(() => map.userDrag({ lat: 37.6, lng: 127 }));
    expect(addMarker).not.toHaveBeenCalled();
    expect(map.markers()).toEqual(before);

    // 레벨 5에서는 20px이 80px이 된다.
    act(() => map.userZoom(5));
    expect(clusterTexts(map)).toEqual([]);
    expect(pinIds(map)).toEqual(["a", "b"]);

    // 다시 넓게 보면 또 묶는다.
    act(() => map.userZoom(9));
    expect(clusterTexts(map)).toEqual(["2"]);
  });

  it("누른 채 아직 끌지 않은 핀은 그사이 옆에 후보가 들어와도 묶지 않는다", () => {
    const map = createFakeMapView();
    const lone = near("a", 0, { draggable: true });
    const { rerender } = render(
      <PinLayer map={map} pins={[lone]} onOpenCluster={() => undefined} />,
    );
    const element = map.markers()[0]!.element;
    element.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        buttons: 1,
      }),
    );
    rerender(
      <PinLayer
        map={map}
        pins={[lone, near("b", 5), near("c", 10)]}
        onOpenCluster={() => undefined}
      />,
    );
    expect(pinIds(map)).toEqual(["a"]);
    expect(clusterTexts(map)).toEqual(["2"]);
    expect(map.markers().some((m) => m.element === element)).toBe(true);
  });

  it("가장 크게 확대하면 같은 자리의 핀도 묶지 않는다", () => {
    const map = createFakeMapView({
      initial: { center: SEOUL_CITY_HALL, level: 1 },
    });
    render(
      <PinLayer
        map={map}
        pins={[near("a", 0), near("b", 0)]}
        onOpenCluster={() => undefined}
      />,
    );
    expect(pinIds(map)).toEqual(["a", "b"]);
  });
});

describe("카테고리 아이콘", () => {
  it("모든 카테고리를 선 SVG로 그리고 글자(이모지)를 넣지 않는다", () => {
    for (const category of PIN_CATEGORIES) {
      const svg = createCategoryIcon(category);
      expect(svg.getAttribute("stroke")).toBe("currentColor");
      expect(svg.getAttribute("fill")).toBe("none");
      expect(svg.children.length).toBeGreaterThan(0);
      expect(svg.textContent).toBe("");

      const { container } = render(<CategoryIcon category={category} />);
      const rendered = container.querySelector("svg");
      expect(rendered?.innerHTML).toBe(svg.innerHTML);
      cleanup();
    }
  });
});
