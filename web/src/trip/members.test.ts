import { describe, expect, it } from "vitest";
import { buildMemberRows, canRemoveMember, describeMembers } from "./members";

const owner = { id: "p-owner", owner: true };
const minji = { id: "p-minji", owner: false };
const junho = { id: "p-junho", owner: false };
const gone = { id: "p-gone", owner: false, removed: true };

describe("buildMemberRows", () => {
  it("나를 맨 앞에 두고 나머지는 들어온 순서를 지킨다", () => {
    const rows = buildMemberRows([owner, minji, junho], "p-junho", new Set());
    expect(rows.map((row) => row.participant.id)).toEqual([
      "p-junho",
      "p-owner",
      "p-minji",
    ]);
    expect(rows[0]?.isMe).toBe(true);
  });

  it("내보낸 사람은 뺀다", () => {
    const rows = buildMemberRows([owner, gone, minji], "p-owner", new Set());
    expect(rows.map((row) => row.participant.id)).toEqual([
      "p-owner",
      "p-minji",
    ]);
  });

  it("접속 중인 참여자 id로 접속 여부를 붙인다", () => {
    const rows = buildMemberRows(
      [owner, minji, junho],
      "p-owner",
      new Set(["p-owner", "p-junho"]),
    );
    expect(rows.map((row) => row.online)).toEqual([true, false, true]);
  });
});

describe("describeMembers", () => {
  it("참여자 수와 접속 중인 사람 수를 쓴다", () => {
    const rows = buildMemberRows(
      [owner, minji, junho, gone],
      "p-owner",
      new Set(["p-owner", "p-minji", "p-gone"]),
    );
    expect(describeMembers(rows)).toBe("참여자 3명 · 2명 접속 중");
  });

  it("아무도 접속해 있지 않으면 수만 쓴다", () => {
    expect(describeMembers(buildMemberRows([owner], "x", new Set()))).toBe(
      "참여자 1명",
    );
  });
});

describe("canRemoveMember", () => {
  it("만든 사람만 남을 내보낸다", () => {
    expect(canRemoveMember(true, minji)).toBe(true);
    expect(canRemoveMember(false, minji)).toBe(false);
  });

  it("만든 사람 자신과 이미 내보낸 사람은 내보내지 않는다", () => {
    expect(canRemoveMember(true, owner)).toBe(false);
    expect(canRemoveMember(true, gone)).toBe(false);
  });
});
