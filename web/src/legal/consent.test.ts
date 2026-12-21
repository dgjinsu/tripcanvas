import { describe, expect, it } from "vitest";
import {
  agreedDateText,
  changedSince,
  consentText,
  CURRENT_VERSIONS,
} from "./consent";
import { PRIVACY_VERSION, TERMS_VERSION } from "./siteInfo";

// 하루의 가운데라 대부분의 시간대에서 같은 날이다.
const NOON = "2026-12-21T12:00:00Z";

describe("changedSince", () => {
  it("동의한 적이 없으면 바뀐 것이 없다", () => {
    expect(changedSince(null)).toEqual({ terms: false, privacy: false });
  });

  it("지금 판에 동의했으면 바뀐 것이 없다", () => {
    expect(changedSince({ ...CURRENT_VERSIONS, agreedAt: NOON })).toEqual({
      terms: false,
      privacy: false,
    });
  });

  it("판이 다른 문서만 바뀐 것이다", () => {
    expect(
      changedSince({
        termsVersion: TERMS_VERSION,
        privacyVersion: "2000-01-01",
        agreedAt: NOON,
      }),
    ).toEqual({ terms: false, privacy: true });
    expect(
      changedSince({
        termsVersion: "2000-01-01",
        privacyVersion: PRIVACY_VERSION,
        agreedAt: NOON,
      }),
    ).toEqual({ terms: true, privacy: false });
  });
});

describe("agreedDateText", () => {
  it("동의한 날을 한국어 날짜로 쓴다", () => {
    expect(agreedDateText(NOON)).toBe("2026년 12월 21일");
  });

  it("읽을 수 없는 시각이면 빈 글이다", () => {
    expect(agreedDateText("어제")).toBe("");
  });
});

describe("consentText", () => {
  it("동의하지 않았으면 그렇게 쓴다", () => {
    expect(consentText(null)).toBe("하지 않았어요");
  });

  it("동의했으면 날짜를 쓴다", () => {
    expect(consentText({ ...CURRENT_VERSIONS, agreedAt: NOON })).toBe(
      "2026년 12월 21일",
    );
  });
});
