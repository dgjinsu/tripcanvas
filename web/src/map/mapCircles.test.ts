// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createFakeMapView } from "../test/fakeMapView";
import { createCircleLayer, type CircleView } from "./mapCircles";

const A = { lat: 35.15, lng: 129.11 };
const B = { lat: 35.16, lng: 129.12 };
const STYLE = {
  strokeColor: "#1A1D23",
  strokeWidth: 1,
  strokeOpacity: 0.4,
  fillColor: "#1A1D23",
  fillOpacity: 0.05,
};

function circle(
  id: string,
  center = A,
  radius = 1200,
  style = STYLE,
): CircleView {
  return { id, center, radius, style };
}

describe("원 층", () => {
  it("원을 그리고, 바뀐 가운데와 반지름과 모양만 고치고, 빠진 원은 내린다", () => {
    const map = createFakeMapView();
    const addCircle = vi.spyOn(map, "addCircle");
    const layer = createCircleLayer(map);

    layer.update([circle("a"), circle("b", B)]);
    expect(map.circles()).toHaveLength(2);
    expect(addCircle).toHaveBeenCalledTimes(2);

    const [first, second] = map.circles();
    layer.update([
      circle("a", B, 800),
      circle("b", B, 1200, { ...STYLE, strokeWidth: 2 }),
    ]);
    expect(addCircle).toHaveBeenCalledTimes(2);
    expect(first).toMatchObject({ center: B, radius: 800 });
    expect(second?.style.strokeWidth).toBe(2);

    layer.update([circle("b", B)]);
    expect(map.circles()).toEqual([second]);
    expect(second?.style.strokeWidth).toBe(1);
  });

  it("같은 값이면 어댑터를 부르지 않는다", () => {
    const map = createFakeMapView();
    const layer = createCircleLayer(map);
    layer.update([circle("a")]);
    const handleSpy = vi.spyOn(map, "addCircle");
    layer.update([circle("a", { ...A })]);
    expect(handleSpy).not.toHaveBeenCalled();
    expect(map.circles()).toHaveLength(1);
  });

  it("반지름이 0 이하인 원은 그리지 않는다", () => {
    const map = createFakeMapView();
    const layer = createCircleLayer(map);
    layer.update([circle("a", A, 0)]);
    expect(map.circles()).toHaveLength(0);
  });

  it("destroy는 그린 원을 모두 내린다", () => {
    const map = createFakeMapView();
    const layer = createCircleLayer(map);
    layer.update([circle("a"), circle("b", B)]);
    layer.destroy();
    expect(map.circles()).toHaveLength(0);
  });
});
