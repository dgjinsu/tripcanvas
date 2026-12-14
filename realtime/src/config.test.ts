import { describe, expect, it } from "vitest";
import { DEFAULT_PORT, readConfig } from "./config.js";

describe("readConfig", () => {
  it("REALTIME_PORT가 없으면 기본 포트를 쓴다", () => {
    expect(readConfig({}).port).toBe(DEFAULT_PORT);
    expect(readConfig({ REALTIME_PORT: "" }).port).toBe(DEFAULT_PORT);
  });

  it("REALTIME_PORT를 숫자로 읽는다", () => {
    expect(readConfig({ REALTIME_PORT: "4321" }).port).toBe(4321);
  });

  it("포트로 쓸 수 없는 값이면 멈춘다", () => {
    expect(() => readConfig({ REALTIME_PORT: "abc" })).toThrow();
    expect(() => readConfig({ REALTIME_PORT: "70000" })).toThrow();
  });
});
