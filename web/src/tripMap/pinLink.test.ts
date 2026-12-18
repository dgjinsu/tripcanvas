import { describe, expect, it, vi } from "vitest";
import { createPinLink, nextLinked, revealScrollTop } from "./pinLink";

describe("목록과 지도 잇기 (결정 0073)", () => {
  it("벗어난 핀이 지금 값일 때만 비운다", () => {
    expect(nextLinked(null, { type: "enter", id: "a" })).toBe("a");
    expect(nextLinked("a", { type: "leave", id: "a" })).toBeNull();
    // 줄에서 핀으로 바로 옮기면 새 enter가 옛 leave보다 먼저 온다.
    expect(nextLinked("b", { type: "leave", id: "a" })).toBe("b");
  });

  it("값이 바뀔 때만 알린다", () => {
    const link = createPinLink();
    const listener = vi.fn();
    const off = link.subscribe(listener);
    link.enter("a");
    link.enter("a");
    link.leave("b");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(link.getSnapshot()).toBe("a");
    link.enter("b");
    link.leave("a");
    expect(link.getSnapshot()).toBe("b");
    link.leave("b");
    expect(link.getSnapshot()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
    off();
    link.enter("c");
    expect(listener).toHaveBeenCalledTimes(3);
  });

  describe("누른 핀의 줄까지 밀기", () => {
    const view = { top: 100, bottom: 500 };

    it("다 보이는 줄이 하나라도 있으면 밀지 않는다", () => {
      expect(revealScrollTop([{ top: 120, bottom: 160 }], view, 300)).toBe(
        null,
      );
      // 숙소처럼 같은 핀이 두 줄이면 하나만 보여도 된다.
      expect(
        revealScrollTop(
          [
            { top: -200, bottom: -160 },
            { top: 400, bottom: 440 },
          ],
          view,
          300,
        ),
      ).toBe(null);
      expect(revealScrollTop([], view, 300)).toBe(null);
    });

    it("위에 가려진 줄은 위로, 아래에 가려진 줄은 아래로 민다. 끝에서 8px 띄운다", () => {
      // 위 탭 아래로 반쯤 들어간 줄
      expect(revealScrollTop([{ top: 80, bottom: 120 }], view, 300)).toBe(272);
      expect(revealScrollTop([{ top: 700, bottom: 740 }], view, 300)).toBe(548);
      // 맨 위를 넘지 않는다.
      expect(revealScrollTop([{ top: 40, bottom: 80 }], view, 20)).toBe(0);
    });

    it("보이는 곳보다 긴 줄은 위를 맞춘다", () => {
      expect(revealScrollTop([{ top: 600, bottom: 1100 }], view, 0)).toBe(492);
    });
  });
});
