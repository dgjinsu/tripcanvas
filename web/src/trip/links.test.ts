import { describe, expect, it } from "vitest";
import { inviteLink, realtimeUrl, tripDocumentName } from "./links";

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
});
