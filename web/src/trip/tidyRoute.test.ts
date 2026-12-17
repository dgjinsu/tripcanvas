import { describe, expect, it } from "vitest";
import type { LatLng } from "../geo/latLng";
import { tidyOrder, type TidyInput, type TidyStop } from "./tidyRoute";

/** 남북으로 한 줄에 선 자리. 1이 약 1.1km, 어림한 이동 시간으로 4분쯤이다 */
const at = (n: number): LatLng => ({ lat: 35 + n / 100, lng: 129 });
const stop = (
  n: number | null,
  arriveAt: number | null = null,
  stay: number | null = null,
): TidyStop => ({ position: n === null ? null : at(n), arriveAt, stay });

function input(stops: TidyStop[], rest: Partial<TidyInput> = {}): TidyInput {
  return {
    stops,
    start: { position: at(0) },
    end: { position: at(0) },
    startAt: null,
    lastDay: false,
    ...rest,
  };
}
const orderOf = (i: TidyInput) => tidyOrder(i)?.order ?? null;
const clock = (hour: number) => hour * 60;

describe("동선 정리 제안", () => {
  it("왔다 갔다 하는 날에 덜 도는 순서와 두 거리를 준다", () => {
    const found = tidyOrder(input([stop(1), stop(9), stop(2), stop(8)]))!;
    // 같은 길이면 지금 순서에 가까운 쪽이다.
    expect(found.order).toEqual([0, 1, 3, 2]);
    expect(Math.round(found.before / 1112)).toBe(30);
    expect(Math.round(found.after / 1112)).toBe(18);
  });

  it("1km나 10%보다 적게 줄면 제안하지 않는다", () => {
    expect(orderOf(input([stop(1), stop(2), stop(3)]))).toBeNull();
    // 2.0 → 1.6km. 비율은 크지만 0.4km뿐이다.
    const near = { end: { position: at(1) } };
    expect(orderOf(input([stop(0.6), stop(0.2)], near))).toBeNull();
    // 112 → 110km. 2km지만 2%다.
    const far = { end: { position: at(100) } };
    expect(orderOf(input([stop(51), stop(50)], far))).toBeNull();
    expect(orderOf(input([stop(90), stop(50)], far))).toEqual([1, 0]);
  });

  it("장소가 없거나 하나거나 너무 많으면 제안하지 않는다", () => {
    expect(orderOf(input([]))).toBeNull();
    expect(orderOf(input([stop(5)]))).toBeNull();
    const many = Array.from({ length: 201 }, (_, i) => stop((i * 37) % 201));
    expect(orderOf(input(many))).toBeNull();
  });

  it("시작 숙소가 없으면 첫 장소를 그대로 둔다", () => {
    const stops = [stop(5), stop(0), stop(6), stop(1)];
    const free = input(stops, { start: null, end: null });
    expect(orderOf(free)?.[0]).toBe(0);
    expect(orderOf(free)).toEqual([0, 2, 3, 1]);
    // 숙소는 있는데 자리를 모를 때도 같다.
    expect(orderOf({ ...free, start: { position: null } })).toEqual([
      0, 2, 3, 1,
    ]);
  });

  it("마지막 Day이거나 끝 숙소의 자리를 모르면 마지막 장소도 그대로 둔다", () => {
    const stops = [stop(5), stop(0), stop(6), stop(1)];
    const free = input(stops, { start: null, end: null });
    for (const fixed of [
      { ...free, lastDay: true },
      { ...free, end: { position: null } },
    ]) {
      expect(orderOf(fixed)).toEqual([0, 2, 1, 3]);
    }
  });

  it("위치를 모르는 곳은 제자리에 둔다", () => {
    const stops = [stop(1), stop(9), stop(null), stop(2), stop(8)];
    const order = orderOf(input(stops))!;
    expect(order[2]).toBe(2);
    expect(order).toEqual([0, 1, 2, 4, 3]);
  });

  it("방문 시각이 있는 곳끼리는 시각 순서를 지킨다", () => {
    const zigzag = [
      stop(1, clock(10)),
      stop(9, clock(12)),
      stop(2, clock(15)),
      stop(8, clock(18)),
    ];
    expect(orderOf(input(zigzag))).toBeNull();
    // 시각이 없는 곳은 그 사이로 옮긴다.
    const mixed = [stop(1), stop(9), stop(2, clock(15)), stop(8)];
    expect(orderOf(input(mixed, { startAt: clock(9) }))).toEqual([0, 1, 3, 2]);
  });

  it("시각 순서가 거꾸로면 시각대로 놓는 제안만 한다", () => {
    const wrong = [
      stop(1),
      stop(9, clock(18)),
      stop(2, clock(11)),
      stop(8, clock(15)),
    ];
    const order = orderOf(input(wrong))!;
    expect(order.filter((i) => i > 0)).toEqual([2, 3, 1]);
  });

  it("약속 앞에 장소를 몰아넣어 더 늦어지면 제안하지 않는다", () => {
    // 11시 약속이 5에 있다. 가는 길에 있는 세 곳은 지금 약속 뒤다.
    const before = [
      stop(5, clock(11)),
      stop(1, null, 90),
      stop(6, null, 90),
      stop(2, null, 90),
    ];
    const day = { startAt: clock(10), end: { position: at(6) } };
    const order = orderOf(input(before, day));
    // 약속은 맨 앞에 남고 뒤만 정리한다.
    expect(order).toEqual([0, 1, 3, 2]);
    // 머무는 시간을 안 적었어도 0분으로 보지 않는다.
    const blank = before.map(({ position, arriveAt }) => ({
      position,
      arriveAt,
      stay: null,
    }));
    expect(orderOf(input(blank, day))?.[0]).toBe(0);
    // 약속이 늦은 오후면 앞에 들러도 된다.
    const late = before.map((s) =>
      s.arriveAt === null ? s : { ...s, arriveAt: clock(17) },
    );
    expect(orderOf(input(late, day))).toEqual([1, 3, 0, 2]);
  });

  it("낮에 갈 곳을 저녁 약속 뒤로 밀지 않는다", () => {
    const start = { position: at(8) };
    const stops = [stop(1), stop(2), stop(8, clock(18))];
    // 가장 짧은 순서는 18시 뒤에 두 곳을 들르지만 하루가 더 늦게 끝난다.
    expect(orderOf(input(stops, { start }))).toBeNull();
    const free = stops.map((s) => ({ ...s, arriveAt: null }));
    expect(orderOf(input(free, { start }))).toEqual([2, 1, 0]);
  });

  it("같은 입력이면 늘 같은 순서다", () => {
    const stops = Array.from({ length: 30 }, (_, i) => stop((i * 11) % 30));
    expect(tidyOrder(input(stops))).toEqual(tidyOrder(input(stops)));
  });
});
