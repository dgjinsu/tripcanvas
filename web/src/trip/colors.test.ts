import { describe, expect, it } from "vitest";
import {
  availableColors,
  colorName,
  isOwnerParticipant,
  PARTICIPANT_COLORS,
} from "./colors";

describe("availableColors", () => {
  it("아무도 없으면 6개 모두 쓸 수 있다", () => {
    expect(availableColors([])).toEqual(PARTICIPANT_COLORS);
  });

  it("이미 쓰는 색을 뺀다. 대소문자는 가리지 않는다", () => {
    const used = [{ color: "#2563EB" }, { color: "#db2777" }];
    expect(availableColors(used).map((c) => c.name)).toEqual([
      "초록",
      "주황",
      "보라",
      "청록",
    ]);
  });

  it("6개를 모두 쓰면 비어 있다", () => {
    expect(
      availableColors(PARTICIPANT_COLORS.map((c) => ({ color: c.value }))),
    ).toEqual([]);
  });
});

describe("색 이름과 만든 사람", () => {
  it("색 값으로 이름을 찾는다", () => {
    expect(colorName("#0e7490")).toBe("청록");
    expect(colorName("#000000")).toBe("");
  });

  it("파랑은 만든 사람이다", () => {
    expect(isOwnerParticipant({ color: "#2563eb" })).toBe(true);
    expect(isOwnerParticipant({ color: "#DB2777" })).toBe(false);
  });
});
