import { describe, expect, it } from "vitest";
import { parseServerNotice } from "./serverNotice";

describe("parseServerNotice", () => {
  it("참여자 목록이 바뀌었다는 서버 메시지를 읽는다 (결정 0091)", () => {
    // 실시간 서버의 PARTICIPANTS_CHANGED와 같은 글이다.
    expect(parseServerNotice('{"type":"participants"}')).toBe("participants");
  });

  it("모르는 메시지와 읽을 수 없는 글은 버린다", () => {
    expect(parseServerNotice('{"type":"trip"}')).toBeNull();
    expect(parseServerNotice('{"type":1}')).toBeNull();
    expect(parseServerNotice('{"kind":"participants"}')).toBeNull();
    expect(parseServerNotice('"participants"')).toBeNull();
    expect(parseServerNotice("null")).toBeNull();
    expect(parseServerNotice("participants")).toBeNull();
    expect(parseServerNotice("")).toBeNull();
  });
});
