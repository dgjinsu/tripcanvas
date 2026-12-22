import { describe, expect, it } from "vitest";
import { EACH, type PackingItem } from "../collab/packing";
import {
  assigneeOptions,
  buildPackingGroups,
  packingPeople,
  packingSummary,
} from "./packingViews";

const people = [
  { id: "u1", nickname: "진수" },
  { id: "u2", nickname: "민지" },
  { id: "u3", nickname: "준호" },
  { id: "u4", nickname: "서연", removed: true },
];

const item = (id: string, patch: Partial<PackingItem> = {}): PackingItem => ({
  id,
  text: id,
  assignee: null,
  packed: null,
  packedBy: [],
  ...patch,
});

const groupsOf = (...items: PackingItem[]) =>
  buildPackingGroups(items, people, "u2");

describe("준비물 묶음", () => {
  it("각자와 내가 맡은 것, 맡은 사람 없음, 남이 맡은 것으로 나누고 순서를 지킨다", () => {
    const groups = groupsOf(
      item("버너"),
      item("충전기", { assignee: "u2" }),
      item("텐트", { assignee: "u1" }),
      item("여권", { assignee: EACH }),
    );
    expect(groups.mine.map((r) => r.id)).toEqual(["충전기", "여권"]);
    expect(groups.unassigned.map((r) => r.id)).toEqual(["버너"]);
    expect(groups.others.map((r) => [r.id, r.assigneeLabel])).toEqual([
      ["텐트", "진수"],
    ]);
  });

  it("각자 챙길 것은 지금 있는 사람만 세고 아직인 사람을 적는다", () => {
    const row = (packedBy: string[]) =>
      groupsOf(item("여권", { assignee: EACH, packedBy })).mine[0];
    expect(row(["u3", "u4"])).toMatchObject({
      checked: false,
      note: "3명 중 1명 · 아직: 나, 진수",
    });
    expect(row(["u1", "u2", "u3"])).toMatchObject({
      checked: true,
      note: "3명 모두 챙겼어요",
    });
  });

  it("내보낸 사람이 맡은 것은 맡은 사람이 없는 것이고, 그 사람의 체크는 남긴다", () => {
    const [row] = groupsOf(
      item("버너", { assignee: "u4", packed: { by: "u4" } }),
    ).unassigned;
    expect(row).toMatchObject({
      assignee: "",
      checked: true,
      note: "나간 서연이 챙겼다고 표시했어요",
    });
  });

  it("맡은 사람이 아닌 사람이 체크했을 때만 누가 챙겼는지 적는다", () => {
    const note = (assignee: string | null, by: string | null) => {
      const g = groupsOf(item("버너", { assignee, packed: { by } }));
      return [...g.mine, ...g.unassigned, ...g.others][0]?.note;
    };
    expect(note("u1", "u1")).toBeNull();
    expect(note("u1", "u3")).toBe("준호가 챙겼어요");
    expect(note(null, "u2")).toBe("내가 챙겼어요");
    expect(note(null, null)).toBeNull();
    expect(note(null, "u9")).toBe("알 수 없는 사람이 챙겼어요");
  });

  it("목록에 없는 사람이 맡은 것은 남이 맡은 것으로 둔다", () => {
    expect(groupsOf(item("버너", { assignee: "u9" })).others[0]).toMatchObject({
      assignee: "u9",
      assigneeLabel: "알 수 없는 사람",
    });
  });

  it("내가 챙길 것이 몇 개 남았는지 적는다", () => {
    expect(packingSummary(groupsOf(item("버너")))).toBeNull();
    const mine = item("충전기", { assignee: "u2" });
    expect(
      packingSummary(groupsOf(mine, item("여권", { assignee: EACH }))),
    ).toBe("내가 챙길 것이 2개 남았어요");
    expect(packingSummary(groupsOf({ ...mine, packed: { by: "u2" } }))).toBe(
      "내가 챙길 것을 다 챙겼어요",
    );
  });

  it("고를 수 있는 사람은 나를 앞에 두고 내보낸 사람을 뺀다", () => {
    expect(assigneeOptions(people, "u2").map((o) => o.label)).toEqual([
      "정하지 않음",
      "각자 챙기기",
      "민지 (나)",
      "진수",
      "준호",
    ]);
  });

  it("참여자 id만 모은다", () => {
    expect(
      packingPeople([
        item("a", { assignee: EACH, packedBy: ["u1"] }),
        item("b", { assignee: "u2", packed: { by: "u3" } }),
        item("c", { packed: { by: null } }),
      ]),
    ).toEqual(["u1", "u2", "u3"]);
  });
});

describe("보기 권한인 사람 (결정 0103)", () => {
  const withViewer = [
    ...people,
    { id: "u5", nickname: "엄마", role: "VIEW" as const },
    { id: "u6", nickname: "아빠", role: "EDIT" as const },
  ];
  const eachRow = (meId: string) =>
    buildPackingGroups(
      [item("여권", { assignee: EACH, packedBy: ["u1", "u2", "u3"] })],
      withViewer,
      meId,
    ).mine[0];

  it("각자 챙길 것의 인원과 아직인 사람에서 뺀다. role이 없으면 편집으로 센다", () => {
    expect(eachRow("u2")?.note).toBe("4명 중 3명 · 아직: 아빠");
  });

  it("보는 사람이 보기 권한이어도 같은 수다", () => {
    expect(eachRow("u5")?.note).toBe("4명 중 3명 · 아직: 아빠");
  });

  it("맡은 사람 고르기에서 빼고, 이미 맡긴 것은 그 이름으로 남긴다", () => {
    expect(assigneeOptions(withViewer, "u2").map((o) => o.label)).toEqual([
      "정하지 않음",
      "각자 챙기기",
      "민지 (나)",
      "진수",
      "준호",
      "아빠",
    ]);
    expect(
      buildPackingGroups([item("버너", { assignee: "u5" })], withViewer, "u2")
        .others[0],
    ).toMatchObject({ assignee: "u5", assigneeLabel: "엄마" });
  });
});
