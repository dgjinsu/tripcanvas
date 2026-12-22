import { describe, expect, it, vi } from "vitest";
import { canWebShare, webShare } from "./webShare";

const data = {
  title: "부산",
  text: "초대해요",
  url: "https://x.example/join/a",
};

describe("휴대폰 공유하기", () => {
  it("share가 있을 때만 쓸 수 있다", () => {
    expect(canWebShare({})).toBe(false);
    expect(canWebShare({ share: () => Promise.resolve() })).toBe(true);
  });

  it("보내면 shared, 사람이 닫으면 cancelled, 그 밖에는 failed다", async () => {
    const share = vi.fn(() => Promise.resolve());
    expect(await webShare(data, { share })).toBe("shared");
    expect(share).toHaveBeenCalledWith(data);

    const abort = () => Promise.reject(new DOMException("닫음", "AbortError"));
    expect(await webShare(data, { share: abort })).toBe("cancelled");

    const denied = () =>
      Promise.reject(new DOMException("막힘", "NotAllowedError"));
    expect(await webShare(data, { share: denied })).toBe("failed");
    expect(await webShare(data, {})).toBe("failed");
  });
});
