import { describe, expect, it } from "vitest";
import { shouldShowStartGuide, type StartGuideInput } from "./emptyTrip";

const empty: StartGuideInput = {
  pinCount: 0,
  everSynced: true,
  canEdit: true,
  panelOpen: false,
  previewing: false,
  dismissed: false,
};

describe("shouldShowStartGuide", () => {
  it("서버와 맞춘 빈 여행이면 보인다", () => {
    expect(shouldShowStartGuide(empty)).toBe(true);
  });

  it("핀이 하나라도 있으면 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, pinCount: 1 })).toBe(false);
  });

  it("서버와 맞추기 전에는 이 기기 저장본이 비어 있어도 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, everSynced: false })).toBe(false);
  });

  it("보기 권한, 닫음, 패널이 열린 동안에는 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, canEdit: false })).toBe(false);
    expect(shouldShowStartGuide({ ...empty, dismissed: true })).toBe(false);
    expect(shouldShowStartGuide({ ...empty, panelOpen: true })).toBe(false);
  });

  it("검색 결과를 지도에 그리는 동안에는 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, previewing: true })).toBe(false);
  });
});
