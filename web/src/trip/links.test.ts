import { describe, expect, it } from "vitest";
import {
  inviteLink,
  pageDocumentName,
  realtimeUrl,
  tripDocumentName,
} from "./links";

describe("주소", () => {
  it("초대 링크는 같은 출처의 /join/{코드}다", () => {
    expect(inviteLink("http://localhost:5173", "abc_DEF-123")).toBe(
      "http://localhost:5173/join/abc_DEF-123",
    );
  });

  it("실시간 서버는 같은 출처의 /realtime이다", () => {
    expect(realtimeUrl({ protocol: "http:", host: "localhost:5173" })).toBe(
      "ws://localhost:5173/realtime",
    );
    expect(
      realtimeUrl({ protocol: "https:", host: "tripcanvas.example" }),
    ).toBe("wss://tripcanvas.example/realtime");
  });

  it("여행 문서 이름은 trip:{여행 id}다", () => {
    expect(tripDocumentName("018f")).toBe("trip:018f");
  });

  it("핀 페이지 이름은 page:{여행 id}:{핀 id}다", () => {
    const pinId = "0195f3a2-7c41-4e8a-9d2b-5f6a7b8c9d0e";
    expect(pageDocumentName("018f", pinId)).toBe(`page:018f:${pinId}`);
  });

  it("핀 id가 소문자 UUID가 아니면 페이지가 없다", () => {
    for (const pinId of [
      "p1",
      "",
      "0195F3A2-7C41-4E8A-9D2B-5F6A7B8C9D0E",
      "0195f3a2-7c41-4e8a-9d2b-5f6a7b8c9d0e:x",
    ]) {
      expect(pageDocumentName("018f", pinId), pinId).toBeNull();
    }
  });
});
