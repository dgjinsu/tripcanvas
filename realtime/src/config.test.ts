import { describe, expect, it } from "vitest";
import { DEFAULT_PORT, readConfig } from "./config.js";

const VALID_ENV = {
  JWT_SECRET: "0123456789abcdef0123456789abcdef",
  POSTGRES_HOST: "localhost",
  POSTGRES_PORT: "5432",
  POSTGRES_DB: "tripcanvas",
  POSTGRES_USER: "tripcanvas",
  POSTGRES_PASSWORD: "secret",
};

describe("readConfig", () => {
  it("REALTIME_PORT가 없으면 기본 포트를 쓴다", () => {
    expect(readConfig(VALID_ENV).port).toBe(DEFAULT_PORT);
    expect(readConfig({ ...VALID_ENV, REALTIME_PORT: "" }).port).toBe(
      DEFAULT_PORT,
    );
  });

  it("REALTIME_PORT를 숫자로 읽는다", () => {
    expect(readConfig({ ...VALID_ENV, REALTIME_PORT: "4321" }).port).toBe(4321);
  });

  it("포트로 쓸 수 없는 값이면 멈춘다", () => {
    expect(() => readConfig({ ...VALID_ENV, REALTIME_PORT: "abc" })).toThrow();
    expect(() =>
      readConfig({ ...VALID_ENV, REALTIME_PORT: "70000" }),
    ).toThrow();
    expect(() => readConfig({ ...VALID_ENV, POSTGRES_PORT: "abc" })).toThrow();
  });

  it("JWT_SECRET을 UTF-8 바이트로 읽는다", () => {
    const { jwtSecret } = readConfig(VALID_ENV);
    expect(new TextDecoder().decode(jwtSecret)).toBe(VALID_ENV.JWT_SECRET);
  });

  it("JWT_SECRET이 없거나 32바이트보다 짧으면 멈춘다", () => {
    expect(() => readConfig({ ...VALID_ENV, JWT_SECRET: "" })).toThrow(
      /JWT_SECRET/,
    );
    expect(() =>
      readConfig({ ...VALID_ENV, JWT_SECRET: "x".repeat(31) }),
    ).toThrow(/32바이트/);
  });

  it("PostgreSQL 접속 값을 읽는다", () => {
    expect(readConfig(VALID_ENV).postgres).toEqual({
      host: "localhost",
      port: 5432,
      database: "tripcanvas",
      user: "tripcanvas",
      password: "secret",
    });
  });

  it("PostgreSQL 접속 값이 비면 멈춘다", () => {
    for (const name of [
      "POSTGRES_HOST",
      "POSTGRES_DB",
      "POSTGRES_USER",
      "POSTGRES_PASSWORD",
    ]) {
      expect(() => readConfig({ ...VALID_ENV, [name]: "" })).toThrow(name);
    }
  });
});
