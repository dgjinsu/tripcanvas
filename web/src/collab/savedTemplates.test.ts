import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  canDeleteTemplate,
  cleanTemplateName,
  countTemplateBlocks,
  deleteSavedTemplate,
  observeSavedTemplates,
  readSavedTemplates,
  saveTemplate,
  TEMPLATE_BLOCKS_MAX,
  TEMPLATE_JSON_MAX,
  TEMPLATE_NAME_MAX,
  templateFits,
  TRIP_TEMPLATES_MAX,
  type TemplateDraft,
} from "./savedTemplates";
import { tripMaps } from "./tripDoc";
import { createTripUndo, type TripUndo } from "./undo";

// 저장한 틀(결정 0101)을 문서 두 개로 흉내 낸다(docs/realtime.md의 '테스트').

const undos: TripUndo[] = [];
afterEach(() => {
  undos.splice(0).forEach((undo) => undo.destroy());
});

const LINE = { type: "paragraph", content: "예약번호: " };

function draft(name: string, blocks: unknown[] = [LINE]): TemplateDraft {
  return { name, category: "food", blocks };
}

/** 기기 하나. 틀 id와 시각은 사람이 읽기 쉬운 값으로 준다 */
function device(me: string) {
  const doc = new Y.Doc();
  const undo = createTripUndo(doc);
  undos.push(undo);
  return {
    doc,
    undo,
    save: (id: string, name: string, at = 1, blocks: unknown[] = [LINE]) =>
      saveTemplate(doc, draft(name, blocks), {
        participantId: me,
        now: () => at,
        newId: () => id,
      }),
    names: () => readSavedTemplates(doc).map((t) => t.name),
  };
}

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

const mapOf = (doc: Y.Doc) => tripMaps(doc).pageTemplates.toJSON();

describe("틀 저장하고 읽기", () => {
  it("저장한 값을 그대로 읽고, 새것부터 놓는다", () => {
    const a = device("u1");
    expect(a.save("t1", "  맛집\n 메뉴 ", 10)).toBe("saved");
    expect(a.save("t2", "숙소", 20)).toBe("saved");
    expect(readSavedTemplates(a.doc)).toEqual([
      {
        id: "t2",
        name: "숙소",
        category: "food",
        blocks: [LINE],
        by: "u1",
        at: 20,
      },
      {
        id: "t1",
        name: "맛집 메뉴",
        category: "food",
        blocks: [LINE],
        by: "u1",
        at: 10,
      },
    ]);
  });

  it("시각이 같으면 틀 id 순서다", () => {
    const a = device("u1");
    a.save("t2", "둘", 5);
    a.save("t1", "하나", 5);
    expect(a.names()).toEqual(["하나", "둘"]);
  });

  it("저장한 뒤 넘긴 블록을 고쳐도 틀은 그대로다", () => {
    const a = device("u1");
    const blocks = [{ type: "paragraph", content: "처음" }];
    a.save("t1", "틀", 1, blocks);
    blocks[0] = { type: "paragraph", content: "바꿈" };
    expect(readSavedTemplates(a.doc)[0]?.blocks).toEqual([
      { type: "paragraph", content: "처음" },
    ]);
  });

  it("undefined 칸은 문서에 쓰지 않는다", () => {
    const a = device("u1");
    a.save("t1", "틀", 1, [{ type: "paragraph", props: undefined }]);
    expect(readSavedTemplates(a.doc)[0]?.blocks).toEqual([
      { type: "paragraph" },
    ]);
  });

  it("이름이 비었거나 너무 길거나 참여자가 없으면 던진다", () => {
    const a = device("u1");
    expect(() => a.save("t1", " \n ")).toThrow(RangeError);
    expect(() => a.save("t1", "가".repeat(TEMPLATE_NAME_MAX + 1))).toThrow(
      RangeError,
    );
    expect(a.save("t1", "가".repeat(TEMPLATE_NAME_MAX))).toBe("saved");
    expect(() =>
      saveTemplate(a.doc, draft("틀"), { participantId: "" }),
    ).toThrow(RangeError);
  });

  it("블록이 없으면 저장하지 않는다", () => {
    const a = device("u1");
    expect(a.save("t1", "빈 틀", 1, [])).toBe("empty");
    expect(mapOf(a.doc)).toEqual({});
  });

  it("블록 수나 길이가 넘으면 저장하지 않는다", () => {
    const a = device("u1");
    const many = Array.from({ length: TEMPLATE_BLOCKS_MAX + 1 }, () => ({}));
    expect(templateFits(many)).toBe(false);
    expect(a.save("t1", "많음", 1, many)).toBe("too-big");
    const nested = [{ children: many.slice(1) }];
    expect(countTemplateBlocks(nested)).toBe(TEMPLATE_BLOCKS_MAX + 1);
    expect(a.save("t1", "딸림", 1, nested)).toBe("too-big");
    const long = [{ content: "가".repeat(TEMPLATE_JSON_MAX) }];
    expect(a.save("t1", "긺", 1, long)).toBe("too-big");
    expect(mapOf(a.doc)).toEqual({});
    expect(templateFits(many.slice(1))).toBe(true);
  });

  it("여행 하나에 정한 수까지 저장한다", () => {
    const a = device("u1");
    for (let i = 0; i < TRIP_TEMPLATES_MAX; i++) {
      expect(a.save(`t${String(i)}`, `틀 ${String(i)}`)).toBe("saved");
    }
    expect(a.save("over", "넘침")).toBe("full");
    expect(readSavedTemplates(a.doc)).toHaveLength(TRIP_TEMPLATES_MAX);
  });

  it("다른 기기가 쓴 상한을 넘는 틀은 읽지 않고, 저장할 수를 셀 때도 뺀다", () => {
    const a = device("u1");
    const map = tripMaps(a.doc).pageTemplates;
    map.set("long", {
      name: "긴 틀",
      blocks: [{ type: "paragraph", content: "가".repeat(TEMPLATE_JSON_MAX) }],
    });
    map.set("many", {
      name: "많은 틀",
      blocks: Array.from({ length: TEMPLATE_BLOCKS_MAX + 1 }, () => LINE),
    });
    expect(readSavedTemplates(a.doc)).toEqual([]);
    for (let i = 0; i < TRIP_TEMPLATES_MAX; i++) {
      expect(a.save(`t${String(i)}`, `틀 ${String(i)}`)).toBe("saved");
    }
    expect(a.save("over", "넘침")).toBe("full");
  });

  it("모양이 틀린 값은 읽지 않고, 틀린 칸만 모르는 것으로 둔다", () => {
    const a = device("u1");
    const map = tripMaps(a.doc).pageTemplates;
    map.set("no-name", { name: " ", blocks: [LINE] });
    map.set("no-blocks", { name: "틀", blocks: "글" });
    map.set("empty", { name: "틀", blocks: [] });
    map.set("text", "틀");
    map.set("odd", {
      name: "이상한 칸",
      category: "hotel",
      blocks: [LINE],
      by: 3,
      at: -1,
    });
    expect(readSavedTemplates(a.doc)).toEqual([
      {
        id: "odd",
        name: "이상한 칸",
        category: null,
        blocks: [LINE],
        by: null,
        at: null,
      },
    ]);
  });

  it("되돌리기에 담기지 않는다", () => {
    const a = device("u1");
    a.save("t1", "틀");
    expect(a.undo.canUndo()).toBe(false);
    deleteSavedTemplate(a.doc, "t1");
    expect(a.undo.canUndo()).toBe(false);
  });

  it("바뀌면 알리고, 끄면 알리지 않는다", () => {
    const a = device("u1");
    const listener = vi.fn();
    const off = observeSavedTemplates(a.doc, listener);
    a.save("t1", "틀");
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    deleteSavedTemplate(a.doc, "t1");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("이름은 겹친 빈칸과 줄바꿈을 빈칸 하나로 바꾼다", () => {
    expect(cleanTemplateName("  숙소 \n\n  체크  ")).toBe("숙소 체크");
  });
});

describe("틀 동시에 고치기", () => {
  it("두 사람이 같은 이름으로 동시에 저장해도 둘 다 남는다", () => {
    const a = device("u1");
    const b = device("u2");
    a.save("ta", "맛집", 1);
    b.save("tb", "맛집", 2);
    sync(a.doc, b.doc);
    expect(readSavedTemplates(a.doc).map((t) => [t.id, t.by])).toEqual([
      ["tb", "u2"],
      ["ta", "u1"],
    ]);
    expect(mapOf(a.doc)).toEqual(mapOf(b.doc));
  });

  it("한 사람이 지우는 동안 다른 사람이 새로 저장하면 지운 것만 빠진다", () => {
    const a = device("u1");
    const b = device("u2");
    a.save("t1", "숙소");
    sync(a.doc, b.doc);
    expect(deleteSavedTemplate(a.doc, "t1")).toBe(true);
    b.save("t2", "교통", 2);
    sync(a.doc, b.doc);
    expect(a.names()).toEqual(["교통"]);
    expect(mapOf(a.doc)).toEqual(mapOf(b.doc));
  });

  it("둘이 같은 틀을 동시에 지워도 문제없고, 이미 지운 틀은 다시 쓰지 않는다", () => {
    const a = device("u1");
    const b = device("u2");
    a.save("t1", "숙소");
    sync(a.doc, b.doc);
    deleteSavedTemplate(a.doc, "t1");
    deleteSavedTemplate(b.doc, "t1");
    sync(a.doc, b.doc);
    expect(readSavedTemplates(a.doc)).toEqual([]);
    expect(deleteSavedTemplate(a.doc, "t1")).toBe(false);
    expect(mapOf(a.doc)).toEqual(mapOf(b.doc));
  });

  it("끊긴 채 둘이 저장하면 상한을 조금 넘을 수 있고, 넘은 틀도 읽는다", () => {
    const a = device("u1");
    const b = device("u2");
    for (let i = 0; i < TRIP_TEMPLATES_MAX - 1; i++) {
      a.save(`t${String(i)}`, "틀");
    }
    sync(a.doc, b.doc);
    expect(a.save("a-last", "A")).toBe("saved");
    expect(b.save("b-last", "B")).toBe("saved");
    sync(a.doc, b.doc);
    expect(readSavedTemplates(a.doc)).toHaveLength(TRIP_TEMPLATES_MAX + 1);
    expect(a.save("more", "더")).toBe("full");
  });
});

describe("틀 지우기 권한", () => {
  const template = {
    id: "t1",
    name: "틀",
    category: null,
    blocks: [LINE],
    by: "u1",
    at: 1,
  };

  it("내 틀은 내가, 남의 틀은 여행을 만든 사람만 지운다", () => {
    expect(canDeleteTemplate(template, "u1", false)).toBe(true);
    expect(canDeleteTemplate(template, "u2", false)).toBe(false);
    expect(canDeleteTemplate(template, "u2", true)).toBe(true);
  });

  it("저장한 사람을 모르는 틀은 만든 사람만 지운다", () => {
    const unknown = { ...template, by: null };
    expect(canDeleteTemplate(unknown, "", false)).toBe(false);
    expect(canDeleteTemplate(unknown, "u1", false)).toBe(false);
    expect(canDeleteTemplate(unknown, "u1", true)).toBe(true);
  });
});
