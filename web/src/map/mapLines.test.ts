// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createFakeMapView } from "../test/fakeMapView";
import { createLineLayer, type LineView } from "./mapLines";

const A = { lat: 37, lng: 127 };
const B = { lat: 37.01, lng: 127.01 };
const C = { lat: 37.02, lng: 127 };
const STYLE = { color: "#2563EB", width: 4, opacity: 1 };

function line(id: string, path = [A, B], style = STYLE): LineView {
  return { id, path, style };
}

describe("선 층", () => {
  it("선을 그리고, 바뀐 점과 모양만 고치고, 빠진 선은 내린다", () => {
    const map = createFakeMapView();
    const addLine = vi.spyOn(map, "addLine");
    const layer = createLineLayer(map);

    layer.update([line("day-1"), line("day-2", [B, C])]);
    expect(map.lines()).toHaveLength(2);
    expect(addLine).toHaveBeenCalledTimes(2);

    layer.update([
      line("day-1", [A, B, C]),
      line("day-2", [B, C], { ...STYLE, opacity: 0.3 }),
    ]);
    expect(addLine).toHaveBeenCalledTimes(2);
    expect(map.lines().map((l) => l.path.length)).toEqual([3, 2]);
    expect(map.lines()[1]?.style.opacity).toBe(0.3);

    layer.update([line("day-2", [B, C])]);
    expect(map.lines()).toHaveLength(1);
    expect(map.lines()[0]?.style.opacity).toBe(1);
  });

  it("점이 둘보다 적은 선은 그리지 않는다", () => {
    const map = createFakeMapView();
    const layer = createLineLayer(map);
    layer.update([line("day-1", [A])]);
    expect(map.lines()).toHaveLength(0);

    layer.update([line("day-1")]);
    expect(map.lines()).toHaveLength(1);
    layer.update([line("day-1", [A])]);
    expect(map.lines()).toHaveLength(0);
  });

  it("destroy는 그린 선을 모두 내린다", () => {
    const map = createFakeMapView();
    const layer = createLineLayer(map);
    layer.update([line("day-1"), line("day-2")]);
    layer.destroy();
    expect(map.lines()).toHaveLength(0);
  });
});
