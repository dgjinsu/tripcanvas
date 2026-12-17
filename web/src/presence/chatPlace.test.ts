import { describe, expect, it } from "vitest";
import { chatSide } from "./chatPlace";

const size = { width: 800, height: 600 };
const box = { width: 240, height: 40 };

describe("글 상자를 놓는 쪽", () => {
  it("평소에는 오른쪽 아래다", () => {
    expect(chatSide({ x: 400, y: 300 }, size, box)).toEqual({
      left: false,
      up: false,
    });
  });

  it("화면 끝에 걸리면 반대쪽이다", () => {
    expect(chatSide({ x: 790, y: 590 }, size, box)).toEqual({
      left: true,
      up: true,
    });
    expect(chatSide({ x: 10, y: 590 }, size, box)).toEqual({
      left: false,
      up: true,
    });
  });

  it("반대쪽에도 자리가 없으면 그대로 둔다", () => {
    const narrow = { width: 300, height: 50 };
    expect(chatSide({ x: 150, y: 30 }, narrow, box)).toEqual({
      left: false,
      up: false,
    });
  });
});
