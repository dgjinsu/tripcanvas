import { describe, expect, it } from "vitest";
import type { TravelTime } from "../api/endpoints";
import {
  formatDuration,
  isSamePoint,
  legKey,
  legTimeText,
  manualLegText,
  toLegTime,
  totalSeconds,
} from "./travelTime";

const A = { lat: 35.1, lng: 129 };
const B = { lat: 35.11, lng: 129 };
const ok = (seconds: number): TravelTime => ({
  status: "OK",
  seconds,
  meters: 100,
  transfers: null,
});
const without = (status: "NO_ROUTE" | "SAME_PLACE"): TravelTime => ({
  status,
  seconds: null,
  meters: null,
  transfers: null,
});

describe("이동 시간 글", () => {
  it.each([
    [0, "1분"],
    [59, "1분"],
    [89, "1분"],
    [90, "2분"],
    [960, "16분"],
    [3569, "59분"],
    [3570, "1시간"],
    [3600, "1시간"],
    [3900, "1시간 5분"],
    [7200, "2시간"],
  ])("%i초는 %s이다", (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });

  it("상태마다 글이 다르다. 모르거나 실패하면 글이 없다", () => {
    expect(legTimeText("transit", { kind: "ok", seconds: 960 })).toBe(
      "대중교통 16분",
    );
    expect(legTimeText("walk", { kind: "ok", seconds: 600 })).toBe("걷기 10분");
    expect(legTimeText("transit", { kind: "none" })).toBe("대중교통 경로 없음");
    expect(legTimeText("walk", { kind: "same" })).toBe("같은 곳");
    expect(legTimeText("walk", { kind: "loading" })).toBe("찾는 중");
    expect(legTimeText("walk", { kind: "unknown" })).toBeNull();
    expect(legTimeText("walk", { kind: "failed" })).toBeNull();
  });
});

describe("사람이 적은 시간의 글", () => {
  it("수단과 시간을 적는다. 수단이 없으면 이동이다", () => {
    expect(manualLegText({ minutes: 20, mode: "taxi" })).toBe("택시 20분");
    expect(manualLegText({ minutes: 90, mode: "car" })).toBe("차 1시간 30분");
    expect(manualLegText({ minutes: 60, mode: "transit" })).toBe(
      "대중교통 1시간",
    );
    expect(manualLegText({ minutes: 0, mode: null })).toBe("이동 0분");
  });

  it("고른 카카오 종류와 상관없이 적은 수단으로 적는다", () => {
    expect(
      legTimeText("walk", { kind: "manual", minutes: 15, mode: "transit" }),
    ).toBe("대중교통 15분");
  });
});

describe("서버의 답 읽기", () => {
  it("걷기는 2시간까지만 시간을 준다", () => {
    expect(toLegTime("walk", ok(7200))).toEqual({ kind: "ok", seconds: 7200 });
    expect(toLegTime("walk", ok(7201))).toEqual({ kind: "none" });
    expect(toLegTime("transit", ok(9000))).toEqual({
      kind: "ok",
      seconds: 9000,
    });
  });

  it("길이 없거나 같은 곳인 답을 나눈다. 모르는 답은 실패다", () => {
    expect(toLegTime("transit", without("NO_ROUTE"))).toEqual({ kind: "none" });
    expect(toLegTime("walk", without("SAME_PLACE"))).toEqual({ kind: "same" });
    expect(
      toLegTime("walk", { status: "NEW" } as unknown as TravelTime),
    ).toEqual({ kind: "failed" });
    expect(toLegTime("walk", { ...ok(1), seconds: null })).toEqual({
      kind: "failed",
    });
  });
});

describe("하루 합", () => {
  it("모든 구간을 알 때만 더한다. 같은 곳은 0분이다", () => {
    expect(
      totalSeconds([
        { kind: "ok", seconds: 600 },
        { kind: "same" },
        { kind: "ok", seconds: 90 },
      ]),
    ).toBe(690);
  });

  it("사람이 적은 구간은 적은 분으로 더한다", () => {
    expect(
      totalSeconds([
        { kind: "ok", seconds: 600 },
        { kind: "manual", minutes: 20, mode: "taxi" },
        { kind: "manual", minutes: 0, mode: null },
      ]),
    ).toBe(1800);
  });

  it.each(["unknown", "loading", "none", "failed"] as const)(
    "%s 구간이 끼면 합이 없다",
    (kind) => {
      expect(totalSeconds([{ kind: "ok", seconds: 600 }, { kind }])).toBeNull();
    },
  );

  it("구간이 없으면 합이 없다", () => {
    expect(totalSeconds([])).toBeNull();
  });
});

describe("구간 열쇠", () => {
  it("방향이 다르면 다른 구간이다", () => {
    expect(legKey({ from: A, to: B })).not.toBe(legKey({ from: B, to: A }));
    expect(legKey({ from: A, to: B })).toBe(
      legKey({ from: { ...A }, to: { ...B } }),
    );
  });

  it("좌표가 같으면 같은 곳이다", () => {
    expect(isSamePoint({ from: A, to: { ...A } })).toBe(true);
    expect(isSamePoint({ from: A, to: B })).toBe(false);
  });
});
