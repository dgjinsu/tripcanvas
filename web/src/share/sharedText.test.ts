import { describe, expect, it } from "vitest";
import { previewText, readSharedContent } from "./sharedText";

function read(fields: Record<string, string>) {
  return readSharedContent(new URLSearchParams(fields));
}

describe("readSharedContent", () => {
  it.each(["title", "text", "url"])("%s 칸에 온 링크를 읽는다", (field) => {
    expect(read({ [field]: "https://example.com/a" })).toEqual({
      link: "https://example.com/a",
      name: null,
      fromMapApp: false,
    });
  });

  it("글 사이의 링크를 찾고 제목을 이름으로 쓴다", () => {
    expect(
      read({
        title: "흰여울문화마을 : 네이버 블로그",
        text: "https://blog.example.com/1",
      }),
    ).toEqual({
      link: "https://blog.example.com/1",
      name: "흰여울문화마을",
      fromMapApp: false,
    });
  });

  it("지도 앱이 보낸 글에서 이름과 링크를 나눈다", () => {
    expect(
      read({
        text: "[네이버 지도]\n자갈치시장\n부산 중구 자갈치해안로 52\nhttps://naver.me/abcd",
      }),
    ).toEqual({
      link: "https://naver.me/abcd",
      name: "자갈치시장",
      fromMapApp: true,
    });
  });

  it("앱 이름과 장소 이름이 한 줄에 있어도 읽는다", () => {
    expect(read({ text: "[카카오맵] 자갈치시장 https://kko.to/x" })).toEqual({
      link: "https://kko.to/x",
      name: "자갈치시장",
      fromMapApp: true,
    });
  });

  it("지도 앱 이름뿐인 제목은 이름으로 쓰지 않는다", () => {
    expect(
      read({ title: "네이버 지도", url: "https://naver.me/abcd" })?.name,
    ).toBeNull();
  });

  it("문장 끝의 부호는 링크에서 떼고 짝이 맞는 괄호는 둔다", () => {
    expect(read({ text: "여기(https://example.com/a)." })?.link).toBe(
      "https://example.com/a",
    );
    expect(read({ text: "https://example.com/a_(b)" })?.link).toBe(
      "https://example.com/a_(b)",
    );
  });

  it("링크가 여럿이면 첫 링크만 쓴다", () => {
    expect(
      read({ text: "https://example.com/1\nhttps://example.com/2" })?.link,
    ).toBe("https://example.com/1");
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,x",
    "intent://scan/#Intent;end",
    "file:///etc/passwd",
  ])("http·https가 아닌 %s는 링크로 쓰지 않는다", (url) => {
    expect(read({ url })?.link ?? null).toBeNull();
  });

  it("url 칸이 링크가 아니면 text를 본다", () => {
    expect(
      read({ url: "javascript:alert(1)", text: "https://example.com/" })?.link,
    ).toBe("https://example.com/");
  });

  it("링크 없이 이름만 와도 읽는다", () => {
    const shared = read({ text: "  해운대해수욕장  " });
    expect(shared).toEqual({
      link: null,
      name: "해운대해수욕장",
      fromMapApp: false,
    });
    expect(shared && previewText(shared)).toBe("해운대해수욕장");
  });

  it("받은 것이 없으면 null이다", () => {
    expect(read({})).toBeNull();
    expect(read({ title: " ", text: "\n-\n...", url: "" })).toBeNull();
  });

  it("아주 긴 글은 앞부분만 읽는다", () => {
    expect(
      read({ text: `${"가".repeat(10_000)} https://example.com/` })?.link,
    ).toBeNull();
  });

  it("HTML은 글 그대로 둔다", () => {
    expect(read({ text: "<img src=x onerror=alert(1)>" })?.name).toBe(
      "<img src=x onerror=alert(1)>",
    );
  });
});
