import { describe, expect, it } from "vitest";
import { inviteMessage, KAKAO_TEXT_MAX } from "./inviteMessage";

describe("초대 글", () => {
  it("제목, 권한 안내, 로그인 안내를 세 줄로 쓴다", () => {
    expect(inviteMessage("부산 2박 3일", "EDIT")).toBe(
      "‘부산 2박 3일’에 초대해요.\n장소를 넣고 투표할 수 있어요.\n로그인 없이 닉네임만 정하면 들어와요.",
    );
    expect(inviteMessage("  부산 2박 3일 ", "VIEW")).toBe(
      "‘부산 2박 3일’에 초대해요.\n여행을 볼 수 있어요.\n로그인 없이 닉네임만 정하면 들어와요.",
    );
  });

  it("제목이 100자여도 200자 안에 든다", () => {
    const text = inviteMessage("가".repeat(100), "EDIT");
    expect(Array.from(text).length).toBeLessThanOrEqual(KAKAO_TEXT_MAX);
    expect(text).toContain("가".repeat(100));
  });

  it("200자를 넘으면 제목을 줄여 …을 붙이고 딱 200자로 맞춘다", () => {
    const text = inviteMessage("🏖".repeat(300), "EDIT");
    expect(Array.from(text)).toHaveLength(KAKAO_TEXT_MAX);
    expect(text).toMatch(/^‘🏖+…’에 초대해요\.\n/u);
    expect(text.endsWith("로그인 없이 닉네임만 정하면 들어와요.")).toBe(true);
  });
});
