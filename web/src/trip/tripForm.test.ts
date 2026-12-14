import { describe, expect, it } from "vitest";
import { nicknameError, validateTripForm } from "./tripForm";

const good = {
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
};

describe("validateTripForm", () => {
  it("규칙에 맞으면 앞뒤 공백을 지운 값을 돌려준다", () => {
    expect(
      validateTripForm({ ...good, title: "  부산 2박 3일 ", region: " 부산 " }),
    ).toEqual({
      ok: true,
      value: good,
    });
  });

  it("비어 있는 칸마다 안내한다", () => {
    expect(
      validateTripForm({ title: "  ", startDate: "", endDate: "", region: "" }),
    ).toEqual({
      ok: false,
      errors: {
        title: "제목을 넣어 주세요.",
        region: "지역을 넣어 주세요.",
        startDate: "시작 날짜를 골라 주세요.",
        endDate: "끝 날짜를 골라 주세요.",
      },
    });
  });

  it("제목은 100자, 지역은 50자까지다", () => {
    expect(validateTripForm({ ...good, title: "가".repeat(100) }).ok).toBe(
      true,
    );
    expect(validateTripForm({ ...good, title: "가".repeat(101) })).toEqual({
      ok: false,
      errors: { title: "제목은 100자까지 쓸 수 있어요." },
    });
    expect(validateTripForm({ ...good, region: "가".repeat(51) })).toEqual({
      ok: false,
      errors: { region: "지역은 50자까지 쓸 수 있어요." },
    });
  });

  it("끝 날짜는 시작 날짜와 같거나 뒤여야 한다", () => {
    expect(validateTripForm({ ...good, endDate: "2027-03-14" }).ok).toBe(true);
    expect(validateTripForm({ ...good, endDate: "2027-03-13" })).toEqual({
      ok: false,
      errors: { endDate: "끝 날짜는 시작 날짜와 같거나 뒤여야 해요." },
    });
  });

  it("기간은 Day 30개까지다", () => {
    expect(
      validateTripForm({
        ...good,
        startDate: "2027-03-01",
        endDate: "2027-03-30",
      }).ok,
    ).toBe(true);
    expect(
      validateTripForm({
        ...good,
        startDate: "2027-03-01",
        endDate: "2027-03-31",
      }),
    ).toEqual({
      ok: false,
      errors: { endDate: "기간은 30일까지 정할 수 있어요." },
    });
  });
});

describe("nicknameError", () => {
  it("1~30자면 통과한다", () => {
    expect(nicknameError(" 준호 ")).toBeNull();
    expect(nicknameError("가".repeat(30))).toBeNull();
  });

  it("비었거나 30자를 넘으면 안내한다", () => {
    expect(nicknameError("   ")).toBe("이름을 넣어 주세요.");
    expect(nicknameError("가".repeat(31))).toBe(
      "이름은 30자까지 쓸 수 있어요.",
    );
  });
});
