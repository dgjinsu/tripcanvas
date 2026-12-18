import { describe, expect, it } from "vitest";
import type { LatLng, Point } from "./mapView";
import {
  CLUSTER_MIN_LEVEL,
  CLUSTER_RADIUS_PX,
  clusterPins,
  clustersAt,
  sameClusters,
} from "./pinClusters";
import type { PinView } from "./pinView";

/** 위도·경도를 그대로 px로 본다. lng가 x, lat이 y다 */
const flat = (latlng: LatLng): Point => ({ x: latlng.lng, y: latlng.lat });

function pin(id: string, x: number, y: number, more: Partial<PinView> = {}) {
  return {
    id,
    position: { lat: y, lng: x },
    category: "cafe",
    label: id,
    kind: "candidate",
    clusterable: true,
    ...more,
  } satisfies PinView;
}

describe("clusterPins", () => {
  it("반지름 안의 후보를 하나로 묶고 숫자와 가운데 자리를 준다", () => {
    const pins = [pin("a", 0, 0), pin("b", 20, 0), pin("c", 10, 30)];
    const result = clusterPins(pins, flat);
    expect(result.pins).toEqual([]);
    expect(result.clusters).toEqual([
      {
        id: "cluster:a",
        ids: ["a", "b", "c"],
        positions: pins.map((p) => p.position),
        position: { lat: 10, lng: 10 },
      },
    ]);
  });

  it("떨어진 핀과 혼자인 핀은 그대로 둔다. 받은 순서를 지킨다", () => {
    const pins = [
      pin("a", 0, 0),
      pin("far", 200, 0),
      pin("b", CLUSTER_RADIUS_PX, 0),
      pin("edge", 0, CLUSTER_RADIUS_PX + 1),
    ];
    const result = clusterPins(pins, flat);
    expect(result.pins.map((p) => p.id)).toEqual(["far", "edge"]);
    expect(result.clusters.map((c) => c.ids)).toEqual([["a", "b"]]);
  });

  it("묶으면 안 되는 핀(동선 번호, 연 카드 등)은 가까워도 그대로 그린다", () => {
    const stop = pin("stop", 1, 1, { kind: "stop", clusterable: undefined });
    const open = pin("open", 2, 2, { open: true, clusterable: false });
    const pins = [pin("a", 0, 0), stop, open, pin("b", 3, 0)];
    const result = clusterPins(pins, flat);
    expect(result.pins.map((p) => p.id)).toEqual(["stop", "open"]);
    expect(result.clusters.map((c) => c.ids)).toEqual([["a", "b"]]);
  });

  it("묶을 핀이 하나뿐이면 받은 목록을 그대로 돌려준다", () => {
    const pins = [pin("a", 0, 0), pin("stop", 0, 0, { clusterable: false })];
    const result = clusterPins(pins, flat);
    expect(result.pins).toBe(pins);
    expect(result.clusters).toEqual([]);
  });

  it("가장 가까운 묶음에 넣는다. 격자 칸 경계를 넘어도 이웃 칸을 본다", () => {
    const pins = [
      pin("left", 0, 0),
      pin("right", 60, 0),
      // 두 묶음 모두 반지름 안이지만 right가 더 가깝다
      pin("mid", 31, 0),
      pin("neighbor", -5, -5),
    ];
    const result = clusterPins(pins, flat);
    expect(result.clusters.map((c) => c.ids)).toEqual([
      ["left", "neighbor"],
      ["right", "mid"],
    ]);
  });

  it("지도를 끌어도(같은 확대) 묶음이 같다", () => {
    const pins = [
      pin("a", 0, 0),
      pin("b", 25, 5),
      pin("c", 100, 100),
      pin("d", 110, 90),
    ];
    const moved = (latlng: LatLng) => ({
      x: latlng.lng + 17.5,
      y: latlng.lat - 203.25,
    });
    expect(
      sameClusters(
        clusterPins(pins, flat).clusters,
        clusterPins(pins, moved).clusters,
      ),
    ).toBe(true);
  });

  it("핀 300개를 빨리 센다", () => {
    const pins = Array.from({ length: 300 }, (_, i) =>
      pin(`p${i}`, (i % 20) * 15, Math.floor(i / 20) * 15),
    );
    const started = performance.now();
    const result = clusterPins(pins, flat);
    expect(performance.now() - started).toBeLessThan(50);
    expect(
      result.pins.length +
        result.clusters.reduce((sum, c) => sum + c.ids.length, 0),
    ).toBe(300);
  });

  it("크게 확대하면 묶지 않는다", () => {
    expect(clustersAt(CLUSTER_MIN_LEVEL)).toBe(true);
    expect(clustersAt(CLUSTER_MIN_LEVEL - 1)).toBe(false);
  });
});

describe("sameClusters", () => {
  it("핀이나 자리가 바뀌면 다르다", () => {
    const base = clusterPins([pin("a", 0, 0), pin("b", 10, 0)], flat).clusters;
    const more = clusterPins(
      [pin("a", 0, 0), pin("b", 10, 0), pin("c", 5, 5)],
      flat,
    ).clusters;
    const moved = clusterPins([pin("a", 0, 0), pin("b", 12, 0)], flat).clusters;
    expect(
      sameClusters(
        base,
        base.map((c) => ({ ...c })),
      ),
    ).toBe(true);
    expect(sameClusters(base, more)).toBe(false);
    expect(sameClusters(base, moved)).toBe(false);
    expect(sameClusters(base, [])).toBe(false);
  });
});
