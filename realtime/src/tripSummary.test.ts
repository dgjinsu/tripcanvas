import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { tripSummaryOf } from "./server.js";

describe("여행 요약", () => {
  it("장소만 센다. 투표로 정할 자리는 빼고, 여행 문서가 아니면 null이다", () => {
    const doc = new Y.Doc();
    const pins = doc.getMap<unknown>("pins");
    pins.set("p1", new Y.Map([["name", "국밥"]]));
    pins.set("p2", new Y.Map([["slot", false]]));
    pins.set("s1", new Y.Map([["slot", true]]));
    expect(tripSummaryOf("trip:t-1", doc)).toEqual({
      tripId: "t-1",
      pinCount: 2,
    });
    expect(tripSummaryOf("pin:t-1:p1", doc)).toBeNull();
  });

  it("지운 장소 기록(deletedPins)은 세지 않는다", () => {
    const doc = new Y.Doc();
    doc.getMap<unknown>("pins").set("p1", new Y.Map([["name", "국밥"]]));
    doc
      .getMap<unknown>("deletedPins")
      .set("p2", { by: "u1", at: 1, pin: { name: "밀면" } });
    expect(tripSummaryOf("trip:t-1", doc)?.pinCount).toBe(1);
  });
});
