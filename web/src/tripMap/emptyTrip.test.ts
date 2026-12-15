import { describe, expect, it } from "vitest";
import { shouldShowStartGuide, type StartGuideInput } from "./emptyTrip";

const empty: StartGuideInput = {
  pinCount: 0,
  connection: { status: "synced", readOnly: false, localLoaded: false },
  canEdit: true,
  panelOpen: false,
  dismissed: false,
};

describe("shouldShowStartGuide", () => {
  it("서버와 맞춘 빈 여행이면 보인다", () => {
    expect(shouldShowStartGuide(empty)).toBe(true);
  });

  it("핀이 하나라도 있으면 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, pinCount: 1 })).toBe(false);
  });

  it("문서를 받기 전에는 숨긴다", () => {
    expect(
      shouldShowStartGuide({
        ...empty,
        connection: {
          status: "connecting",
          readOnly: false,
          localLoaded: false,
        },
      }),
    ).toBe(false);
  });

  it("끊겼어도 이 기기 저장본을 읽었으면 보인다", () => {
    expect(
      shouldShowStartGuide({
        ...empty,
        connection: {
          status: "disconnected",
          readOnly: false,
          localLoaded: true,
        },
      }),
    ).toBe(true);
  });

  it("보기 권한, 닫음, 패널이 열린 동안에는 숨긴다", () => {
    expect(shouldShowStartGuide({ ...empty, canEdit: false })).toBe(false);
    expect(shouldShowStartGuide({ ...empty, dismissed: true })).toBe(false);
    expect(shouldShowStartGuide({ ...empty, panelOpen: true })).toBe(false);
  });
});
