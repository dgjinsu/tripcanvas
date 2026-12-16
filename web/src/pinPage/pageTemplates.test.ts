// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { pageFragment, pageIsBlank, seedPage } from "../collab/pinPage";
import { CATEGORIES } from "../collab/pins";
import { pageEditorOptions } from "./pageEditorOptions";
import {
  insertPageTemplate,
  PAGE_TEMPLATES,
  templatesFor,
  type PageEditor,
  type PageTemplate,
} from "./pageTemplates";

// 두 사람이 같은 빈 페이지에서 틀을 고르거나 쓰는 장면을 문서 두 개로 흉내 낸다(docs/realtime.md의 '테스트').

const mounted: { editor: PageEditor; el: HTMLElement }[] = [];

afterEach(() => {
  for (const { editor, el } of mounted.splice(0)) {
    editor.unmount();
    el.remove();
  }
});

async function openPage(from?: Y.Doc) {
  const doc = new Y.Doc();
  seedPage(doc);
  if (from) {
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(from));
  }
  const editor: PageEditor = BlockNoteEditor.create(
    pageEditorOptions(
      pageFragment(doc),
      { name: "테스트", color: "#2563EB" },
      null,
    ),
  );
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  mounted.push({ editor, el });
  // 편집기는 붙인 다음 차례에 문서를 처음 그린다.
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { doc, editor };
}

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

function lines(editor: PageEditor) {
  return editor.document.map((block) => [
    block.type,
    (Array.isArray(block.content) ? block.content : [])
      .map((c) => ("text" in c ? c.text : ""))
      .join(""),
  ]);
}

function template(id: PageTemplate["id"]): PageTemplate {
  const found = PAGE_TEMPLATES.find((t) => t.id === id);
  if (!found) throw new Error("없는 틀이다");
  return found;
}

const linesOf = (id: PageTemplate["id"]) =>
  template(id).lines.map(({ type, text }) => [type, text]);

const BLANK_LINE = ["paragraph", ""];

/** 첫 빈 줄에 쓴다 */
function write(editor: PageEditor, text: string) {
  const last = editor.document.at(-1);
  if (!last) throw new Error("빈 페이지에도 블록 하나는 있다");
  editor.setTextCursorPosition(last, "end");
  editor.insertInlineContent(text);
}

describe("틀 고르기", () => {
  it("카테고리에 맞는 틀을 맨 앞에 두고 나머지도 모두 보인다", () => {
    const first = CATEGORIES.map((category) => {
      const list = templatesFor(category);
      expect(new Set(list)).toEqual(new Set(PAGE_TEMPLATES));
      expect(list).toHaveLength(PAGE_TEMPLATES.length);
      return [category, list[0]?.id];
    });
    expect(Object.fromEntries(first)).toEqual({
      lodging: "lodging",
      food: "food",
      cafe: "food",
      sight: "sight",
      transport: "transport",
      other: "sight",
    });
  });

  it.each(PAGE_TEMPLATES.map((t) => t.id))(
    "%s 틀을 빈 줄 위에 넣고 빈 줄은 남긴다",
    async (id) => {
      const { doc, editor } = await openPage();
      expect(insertPageTemplate(editor, doc, template(id))).toBe(true);
      expect(lines(editor)).toEqual([...linesOf(id), BLANK_LINE]);
      expect(pageIsBlank(doc)).toBe(false);
    },
  );

  it("처음 채울 줄 끝에 글자 위치를 둔다", async () => {
    const { doc, editor } = await openPage();
    insertPageTemplate(editor, doc, template("lodging"));
    editor.insertInlineContent("AB12");
    expect(lines(editor)[1]).toEqual(["paragraph", "예약번호: AB12"]);
  });

  it("그사이 글이 생겼으면 넣지 않는다", async () => {
    const { doc, editor } = await openPage();
    write(editor, "메모");
    expect(insertPageTemplate(editor, doc, template("food"))).toBe(false);
    expect(lines(editor)).toEqual([["paragraph", "메모"]]);
  });
});

describe("틀 동시에 넣기", () => {
  it("두 사람이 같은 때 다른 틀을 고르면 둘 다 섞이지 않고 들어간다", async () => {
    const a = await openPage();
    const b = await openPage();
    insertPageTemplate(a.editor, a.doc, template("lodging"));
    insertPageTemplate(b.editor, b.doc, template("food"));
    sync(a.doc, b.doc);

    const merged = lines(a.editor);
    expect(merged).toEqual(lines(b.editor));
    expect([
      [...linesOf("lodging"), ...linesOf("food"), BLANK_LINE],
      [...linesOf("food"), ...linesOf("lodging"), BLANK_LINE],
    ]).toContainEqual(merged);
    expect(pageFragment(a.doc).length).toBe(1);
    expect(pageFragment(a.doc).toJSON()).toBe(pageFragment(b.doc).toJSON());
  });

  it("한 사람이 쓰고 한 사람이 틀을 골라도 글과 틀이 모두 남는다", async () => {
    const a = await openPage();
    const b = await openPage();
    write(a.editor, "바다 보이는 방");
    insertPageTemplate(b.editor, b.doc, template("lodging"));
    sync(a.doc, b.doc);

    expect(lines(a.editor)).toEqual([
      ...linesOf("lodging"),
      ["paragraph", "바다 보이는 방"],
    ]);
    expect(lines(b.editor)).toEqual(lines(a.editor));
  });

  it("쓰던 사람은 틀이 들어온 뒤에도 같은 줄에 이어 쓴다", async () => {
    const a = await openPage();
    const b = await openPage();
    write(a.editor, "바다");
    insertPageTemplate(b.editor, b.doc, template("food"));
    sync(a.doc, b.doc);
    a.editor.insertInlineContent(" 보이는 자리");
    sync(a.doc, b.doc);
    expect(lines(b.editor).at(-1)).toEqual(["paragraph", "바다 보이는 자리"]);
  });

  it("각자 고른 틀을 되돌리면 남이 고른 틀만 남는다", async () => {
    const a = await openPage();
    const b = await openPage();
    insertPageTemplate(a.editor, a.doc, template("lodging"));
    insertPageTemplate(b.editor, b.doc, template("food"));
    sync(a.doc, b.doc);
    expect(a.editor.undo()).toBe(true);
    sync(a.doc, b.doc);
    expect(lines(a.editor)).toEqual([...linesOf("food"), BLANK_LINE]);
    expect(lines(b.editor)).toEqual(lines(a.editor));
  });
});

describe("틀 되돌리기", () => {
  it("한 번에 틀이 모두 빠지고 다시 빈 페이지가 된다. 다시 하면 돌아온다", async () => {
    const { doc, editor } = await openPage();
    insertPageTemplate(editor, doc, template("sight"));
    expect(editor.undo()).toBe(true);
    expect(lines(editor)).toEqual([BLANK_LINE]);
    expect(pageIsBlank(doc)).toBe(true);
    expect(editor.redo()).toBe(true);
    expect(lines(editor)).toEqual([...linesOf("sight"), BLANK_LINE]);
  });

  it("넣자마자 쓴 글은 틀과 따로 되돌린다", async () => {
    const { doc, editor } = await openPage();
    insertPageTemplate(editor, doc, template("lodging"));
    editor.insertInlineContent("AB12");
    editor.undo();
    expect(lines(editor)).toEqual([...linesOf("lodging"), BLANK_LINE]);
    editor.undo();
    expect(lines(editor)).toEqual([BLANK_LINE]);
  });

  it("남이 틀 안에 쓴 글은 내가 틀을 되돌려도 남는다", async () => {
    const a = await openPage();
    const b = await openPage();
    insertPageTemplate(a.editor, a.doc, template("lodging"));
    sync(a.doc, b.doc);
    const reservation = b.editor.document[1];
    const packing = b.editor.document[6];
    if (!reservation || !packing) throw new Error("틀이 들어왔다");
    b.editor.setTextCursorPosition(reservation, "end");
    b.editor.insertInlineContent("AB12");
    b.editor.setTextCursorPosition(packing, "end");
    b.editor.insertInlineContent("수영복");
    sync(a.doc, b.doc);

    const kept = [
      ["paragraph", "AB12"],
      ["checkListItem", "수영복"],
      BLANK_LINE,
    ];
    a.editor.undo();
    sync(a.doc, b.doc);
    expect(lines(a.editor)).toEqual(kept);
    expect(lines(b.editor)).toEqual(kept);
    expect(a.editor.document).toEqual(b.editor.document);
    expect(pageFragment(a.doc).toJSON()).toBe(pageFragment(b.doc).toJSON());

    // 다시 하고 또 되돌려도 남의 글은 남는다.
    a.editor.redo();
    sync(a.doc, b.doc);
    const again = lines(a.editor).map(([, text]) => text);
    expect(again.filter((text) => text?.includes("AB12"))).toHaveLength(1);
    expect(again).toContain("수영복");
    expect(again).toContain("체크인: ");
    expect(a.editor.document).toEqual(b.editor.document);
    a.editor.undo();
    sync(a.doc, b.doc);
    expect(lines(a.editor)).toEqual(kept);
    expect(a.editor.document).toEqual(b.editor.document);
  });

  it("남이 틀 안의 글을 고치는 중에 되돌려도 합친 뒤 두 문서가 같다", async () => {
    const a = await openPage();
    const b = await openPage();
    insertPageTemplate(a.editor, a.doc, template("lodging"));
    sync(a.doc, b.doc);
    // 서로 못 본 채 한쪽은 쓰고 한쪽은 되돌린다. 지운 블록 안의 글은 되살릴 수 없다.
    const reservation = b.editor.document[1];
    if (!reservation) throw new Error("틀이 들어왔다");
    b.editor.setTextCursorPosition(reservation, "end");
    b.editor.insertInlineContent("AB12");
    a.editor.undo();
    sync(a.doc, b.doc);
    expect(lines(a.editor)).toEqual([BLANK_LINE]);
    expect(a.editor.document).toEqual(b.editor.document);
    expect(pageFragment(a.doc).toJSON()).toBe(pageFragment(b.doc).toJSON());
  });

  it("틀에 내가 쓴 글은 남이 같은 줄에 썼어도 평소처럼 되돌린다", async () => {
    const a = await openPage();
    const b = await openPage();
    insertPageTemplate(a.editor, a.doc, template("lodging"));
    a.editor.insertInlineContent("AB12");
    sync(a.doc, b.doc);
    const reservation = b.editor.document[1];
    if (!reservation) throw new Error("틀이 들어왔다");
    b.editor.setTextCursorPosition(reservation, "end");
    b.editor.insertInlineContent(" 확인함");
    sync(a.doc, b.doc);
    a.editor.undo();
    expect(lines(a.editor)[1]).toEqual(["paragraph", "예약번호:  확인함"]);
  });
});
