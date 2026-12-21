import { describe, expect, it } from "vitest";
// API 서버가 받는 판(결정 0093). 화면과 서버의 판이 다르면 동의가 409로 막힌다.
import legalVersionsJava from "../../../api/src/main/java/com/tripcanvas/api/account/LegalVersions.java?raw";
import { PRIVACY_VERSION, TERMS_VERSION } from "./siteInfo";

function javaConstant(name: string): string | undefined {
  const match = new RegExp(
    `public static final String ${name} = "([^"]+)";`,
  ).exec(legalVersionsJava);
  return match?.[1];
}

describe("약관 판", () => {
  it("화면의 판과 API 서버의 판이 같다", () => {
    expect(javaConstant("TERMS")).toBe(TERMS_VERSION);
    expect(javaConstant("PRIVACY")).toBe(PRIVACY_VERSION);
  });

  it("판은 시행일 모양이다", () => {
    for (const version of [TERMS_VERSION, PRIVACY_VERSION]) {
      expect(version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});
