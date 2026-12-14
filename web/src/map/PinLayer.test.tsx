// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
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
