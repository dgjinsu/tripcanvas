import { describe, expect, it } from "vitest";
import {
  EDGE_INSETS,
  edgeLabelOffset,
  followStep,
  placeCursor,
  type CursorPlacement,
} from "./edge";

const size = { width: 800, height: 600 };

function outside(placement: CursorPlacement) {
  if (placement.inside) {
    throw new Error("화면 안으로 나왔다");
  }
  return placement;
}

describe("placeCursor", () => {
  it("화면 안이면 그 자리에 그린다. 테두리 위도 안이다", () => {
    expect(placeCursor({ x: 120, y: 80 }, size)).toEqual({
      inside: true,
      x: 120,
      y: 80,
    });
    expect(placeCursor({ x: 0, y: 600 }, size)).toEqual({
      inside: true,
      x: 0,
      y: 600,
    });
  });

  it("왼쪽 밖이면 왼쪽 가장자리에 붙고 왼쪽을 가리킨다", () => {
    const p = outside(placeCursor({ x: -300, y: 200 }, size));
    expect([p.x, p.y]).toEqual([EDGE_INSETS.left, 200]);
    expect(p.angle).toBeCloseTo(Math.PI);
  });

  it("오른쪽 밖이면 오른쪽, 위쪽 밖이면 위를 가리킨다", () => {
    const right = outside(placeCursor({ x: 1000, y: 300 }, size));
    expect([right.x, right.y]).toEqual([800 - EDGE_INSETS.right, 300]);
    expect(right.angle).toBeCloseTo(0);

    const up = outside(placeCursor({ x: 400, y: -50 }, size));
    expect([up.x, up.y]).toEqual([400, EDGE_INSETS.top]);
    expect(up.angle).toBeCloseTo(-Math.PI / 2);
  });

  it("아래쪽은 화면 아래 툴바에 이름표가 걸치지 않게 더 띄운다", () => {
    const down = outside(placeCursor({ x: 30, y: 900 }, size));
    expect(down.y).toBe(600 - EDGE_INSETS.bottom);
    // 툴바의 위끝은 아래에서 76px이다. 화살표 반지름 10을 더한다.
    expect(EDGE_INSETS.bottom).toBeGreaterThanOrEqual(76 + 10);
    expect(down.angle).toBeGreaterThan(0);
    expect(down.angle).toBeLessThan(Math.PI);
  });

  it("모서리 밖이면 모서리에 붙고 대각선을 가리킨다", () => {
    const corner = outside(placeCursor({ x: -100, y: -100 }, size));
    expect([corner.x, corner.y]).toEqual([EDGE_INSETS.left, EDGE_INSETS.top]);
    expect(corner.angle).toBeCloseTo((-3 * Math.PI) / 4, 1);
  });

  it("지도가 아주 작으면 가운데에 둔다", () => {
    const tiny = outside(
      placeCursor({ x: -10, y: -10 }, { width: 20, height: 20 }),
    );
    expect([tiny.x, tiny.y]).toEqual([
      10,
      (EDGE_INSETS.top + 20 - EDGE_INSETS.bottom) / 2,
    ]);
  });
});

describe("edgeLabelOffset", () => {
  it("이름표는 화살표 반대쪽, 화면 안쪽에 둔다", () => {
    // 오른쪽을 가리키면 이름표 오른쪽 끝을 화살표 왼쪽에 둔다.
    expect(edgeLabelOffset(0)).toMatchObject({ alignX: -1, alignY: -0.5 });
    expect(edgeLabelOffset(0).x).toBeLessThan(0);
    // 왼쪽을 가리키면 이름표 왼쪽 끝을 화살표 오른쪽에 둔다.
    expect(edgeLabelOffset(Math.PI)).toMatchObject({ alignX: 0, alignY: -0.5 });
    expect(edgeLabelOffset(Math.PI).x).toBeGreaterThan(0);
    // 위를 가리키면 이름표를 아래에 둔다.
    expect(edgeLabelOffset(-Math.PI / 2)).toMatchObject({
      alignX: -0.5,
      alignY: 0,
    });
    // 아래를 가리키면 이름표를 위에 둔다.
    expect(edgeLabelOffset(Math.PI / 2)).toMatchObject({
      alignX: -0.5,
      alignY: -1,
    });
    // 오른쪽 아래 대각선이면 왼쪽 위에 둔다.
    expect(edgeLabelOffset(Math.PI / 4)).toMatchObject({
      alignX: -1,
      alignY: -1,
    });
  });
});

describe("followStep", () => {
  const from = { lat: 37, lng: 127 };
  const to = { lat: 37.01, lng: 127.02 };

  it("위도·경도 공간에서 목표 쪽으로 다가가고 넘어가지 않는다", () => {
    const next = followStep(from, to, 16);
    expect(next.lat).toBeGreaterThan(from.lat);
    expect(next.lat).toBeLessThan(to.lat);
    // 같은 비율로 움직여 직선 위에 있다.
    expect((next.lng - from.lng) / (next.lat - from.lat)).toBeCloseTo(2);
  });

  it("시간이 지나면 목표에 딱 붙는다", () => {
    let shown = from;
    for (let i = 0; i < 60; i += 1) {
      shown = followStep(shown, to, 16);
    }
    expect(shown).toEqual(to);
  });

  it("시간이 흐르지 않으면 움직이지 않고, 오래 멈췄다면 바로 붙는다", () => {
    expect(followStep(from, to, 0)).toEqual(from);
    expect(followStep(from, to, -5)).toEqual(from);
    expect(followStep(from, to, 10_000)).toEqual(to);
  });
});
