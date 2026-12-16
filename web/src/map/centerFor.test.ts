// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { createFakeMapView } from "../test/fakeMapView";
import { centerFor, setViewFor } from "./centerFor";

const PIN = { lat: 35.1, lng: 129.03 };
const CARD = { top: 72, right: 0, bottom: 360, left: 20 };

describe("덮인 자리를 비우고 가운데 두기", () => {
  it("비울 자리가 없으면 점이 지도 가운데다", () => {
    const map = createFakeMapView();
    expect(centerFor(map, PIN)).toEqual(PIN);
    setViewFor(map, PIN, 4);
    expect(map.getView()).toEqual({ center: PIN, level: 4 });
    expect(map.setView).toHaveBeenCalledOnce();
  });

  it("점이 남은 자리의 가운데에 오고 확대는 그대로다", () => {
    const map = createFakeMapView({ width: 360, height: 640 });
    const center = setViewFor(map, PIN, 4, CARD);
    expect(map.getView()).toEqual({ center, level: 4 });
    const point = map.toPoint(PIN);
    expect(point.x).toBeCloseTo(190);
    expect(point.y).toBeCloseTo((72 + 280) / 2);
  });
});
