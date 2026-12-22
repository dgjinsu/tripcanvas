// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { pageFragment, pageIsBlank, seedPage } from "../collab/pinPage";
import {
  TEMPLATE_BLOCKS_MAX,
  type SavedTemplate,
} from "../collab/savedTemplates";
import { pageEditorOptions } from "./pageEditorOptions";
import {
  insertTemplateBlocks,
  insertTemplateChoice,
  templateChoices,
  type PageEditor,
} from "./pageTemplates";
import {
  templateBlocksToInsert,
  templateFromPage,
  type PageBlockInput,
} from "./templateBlocks";

// 핀 페이지를 틀로 저장하고(결정 0101) 다른 빈 페이지에 넣는 장면. 두 사람은 문서 두 개로 흉내 낸다.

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
  await new Promise((resolve) => setTimeout(resolve, 0));
  return { doc, editor };
}

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

/** 블록을 [종류, 글, 딸린 블록] 모양으로 줄인다 */
type Shape = [string, string, ...Shape[]];
function shape(blocks: readonly unknown[]): Shape[] {
  return blocks.map((raw) => {
    const block = raw as {
      type: string;
      content?: unknown;
      children?: unknown[];
    };
    const text = Array.isArray(block.content)
      ? (block.content as { text?: string; content?: { text: string }[] }[])
          .map((c) => c.text ?? (c.content ?? []).map((t) => t.text).join(""))
          .join("")
      : "";
    return [block.type, text, ...shape(block.children ?? [])];
  });
}

/** 여러 블록 종류가 든 페이지. 끝에 빈 줄 둘이 있다 */
const RICH_PAGE: PageBlockInput[] = [
  { type: "heading", props: { level: 3 }, content: "먹을 것" },
  {
    type: "paragraph",
    content: [
      { type: "text", text: "대표 메뉴: ", styles: { bold: true } },
      {
        type: "link",
        href: "https://example.com/menu",
        content: [{ type: "text", text: "메뉴판", styles: {} }],
      },
    ],
  },
  { type: "checkListItem", props: { checked: true }, content: "예약하기" },
  {
    type: "image",
    props: { url: "/api/trips/t1/photos/p1", name: "메뉴.jpg" },
    children: [{ type: "paragraph", content: "사진 아래 메모" }],
  },
  {
    type: "bulletListItem",
    content: "주차",
    children: [{ type: "bulletListItem", content: "근처 공영 주차장" }],
  },
  {
    type: "table",
    content: {
      type: "tableContent",
      rows: [{ cells: [["메뉴"], ["값"]] }, { cells: [["국밥"], [""]] }],
    },
  },
  { type: "paragraph" },
  { type: "paragraph" },
];

async function richPage() {
  const page = await openPage();
  const first = page.editor.document[0];
  if (!first) throw new Error("빈 페이지에도 블록 하나는 있다");
  page.editor.replaceBlocks([first], RICH_PAGE);
  return page;
}

describe("페이지를 틀로 바꾸기", () => {
  it("블록 id와 기본값 속성을 빼고, 사진을 빼고, 체크를 풀고, 끝의 빈 줄을 뺀다", async () => {
    const { editor } = await richPage();
    const saved = templateFromPage(editor.document);
    expect(saved.slice(0, 3)).toEqual([
      {
        type: "heading",
        props: { level: 3 },
        content: [{ type: "text", text: "먹을 것", styles: {} }],
      },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "대표 메뉴: ", styles: { bold: true } },
          {
            type: "link",
            href: "https://example.com/menu",
            content: [{ type: "text", text: "메뉴판", styles: {} }],
          },
        ],
      },
      {
        type: "checkListItem",
        content: [{ type: "text", text: "예약하기", styles: {} }],
      },
    ]);
    expect(shape(saved)).toEqual([
      ["heading", "먹을 것"],
      ["paragraph", "대표 메뉴: 메뉴판"],
      ["checkListItem", "예약하기"],
      ["paragraph", "사진 아래 메모"],
      ["bulletListItem", "주차", ["bulletListItem", "근처 공영 주차장"]],
      ["table", ""],
    ]);
    expect(JSON.stringify(saved)).not.toContain("photos");
    expect(JSON.stringify(saved)).not.toContain('"id"');
  });

  it("사진만 있는 페이지는 저장할 블록이 없다", async () => {
    const { editor } = await openPage();
    const first = editor.document[0];
    if (!first) throw new Error("블록이 없다");
    editor.replaceBlocks(
      [first],
      [{ type: "image", props: { url: "https://example.com/a.jpg" } }],
    );
    expect(templateFromPage(editor.document)).toEqual([]);
  });
});

describe("저장한 틀 거르기", () => {
  it("스키마에 없는 블록, 속성, 글 모양과 허락하지 않은 링크를 버린다", () => {
    const blocks = templateBlocksToInsert([
      { type: "video", content: "영상" },
      "글",
      null,
      {
        type: "heading",
        props: { level: 9, textColor: 3, textAlignment: "center", x: 1 },
        content: [
          { type: "text", text: "제목", styles: { bold: true, glow: true } },
          { type: "mention", text: "@민지" },
        ],
      },
      {
        type: "paragraph",
        content: [
          {
            type: "link",
            href: "javascript:alert(1)",
            content: [{ type: "text", text: "누르기", styles: {} }],
          },
          { type: "link", href: "tel:0212345678", content: "전화" },
        ],
      },
      { type: "checkListItem", props: { checked: true }, content: "할 일" },
      {
        type: "codeBlock",
        content: [{ type: "text", text: "x", styles: { bold: true } }],
      },
      { type: "table", content: { type: "tableContent", rows: [] } },
    ]);
    expect(blocks).toEqual([
      {
        type: "heading",
        props: { textAlignment: "center" },
        content: [{ type: "text", text: "제목", styles: { bold: true } }],
        children: [],
      },
      {
        type: "paragraph",
        props: {},
        content: [
          { type: "text", text: "누르기", styles: {} },
          {
            type: "link",
            href: "tel:0212345678",
            content: [{ type: "text", text: "전화", styles: {} }],
          },
        ],
        children: [],
      },
      {
        type: "checkListItem",
        props: {},
        content: [{ type: "text", text: "할 일", styles: {} }],
        children: [],
      },
      {
        type: "codeBlock",
        props: {},
        content: [{ type: "text", text: "x", styles: {} }],
        children: [],
      },
    ]);
  });

  it("블록은 정한 수까지만 넣는다", () => {
    const many = Array.from({ length: TEMPLATE_BLOCKS_MAX + 5 }, () => ({
      type: "paragraph",
      content: "줄",
    }));
    expect(templateBlocksToInsert(many)).toHaveLength(TEMPLATE_BLOCKS_MAX);
  });
});

describe("저장한 틀 넣기", () => {
  it("저장한 틀을 다른 빈 페이지의 빈 줄 위에 넣는다", async () => {
    const source = await richPage();
    const saved = templateFromPage(source.editor.document);
    const target = await openPage();
    expect(
      insertTemplateBlocks(
        target.editor,
        target.doc,
        templateBlocksToInsert(saved),
      ),
    ).toBe(true);
    expect(shape(target.editor.document)).toEqual([
      ["heading", "먹을 것"],
      ["paragraph", "대표 메뉴: 메뉴판"],
      ["checkListItem", "예약하기"],
      ["paragraph", "사진 아래 메모"],
      ["bulletListItem", "주차", ["bulletListItem", "근처 공영 주차장"]],
      ["table", ""],
      ["paragraph", ""],
    ]);
    const check = target.editor.document[2];
    expect(check?.props).toMatchObject({ checked: false });
    // 처음 채울 글 줄 끝에 글자 위치를 둔다.
    target.editor.insertInlineContent("!");
    expect(shape(target.editor.document)[1]).toEqual([
      "paragraph",
      "대표 메뉴: 메뉴판!",
    ]);
  });

  it("글이 있는 페이지에는 넣지 않는다", async () => {
    const source = await richPage();
    const blocks = templateBlocksToInsert(
      templateFromPage(source.editor.document),
    );
    expect(insertTemplateBlocks(source.editor, source.doc, blocks)).toBe(false);
    expect(insertTemplateBlocks(source.editor, source.doc, [])).toBe(false);
  });

  it("되돌리면 한 번에 빠지고, 남이 딸린 줄에 쓴 글은 남는다", async () => {
    const source = await richPage();
    const blocks = templateBlocksToInsert(
      templateFromPage(source.editor.document),
    );
    const a = await openPage();
    const b = await openPage();
    insertTemplateBlocks(a.editor, a.doc, blocks);
    sync(a.doc, b.doc);
    const nested = b.editor.document.find(
      (block) => block.type === "bulletListItem",
    )?.children[0];
    if (!nested) throw new Error("딸린 줄이 없다");
    b.editor.setTextCursorPosition(nested, "end");
    b.editor.insertInlineContent(" 1시간 3천 원");
    sync(a.doc, b.doc);

    a.editor.undo();
    sync(a.doc, b.doc);
    expect(shape(a.editor.document)).toEqual([
      ["bulletListItem", "", ["bulletListItem", " 1시간 3천 원"]],
      ["paragraph", ""],
    ]);
    expect(a.doc.getXmlFragment("document-store").toJSON()).toEqual(
      b.doc.getXmlFragment("document-store").toJSON(),
    );
  });

  it("아무도 쓰지 않았으면 되돌려서 다시 빈 페이지가 된다", async () => {
    const source = await richPage();
    const blocks = templateBlocksToInsert(
      templateFromPage(source.editor.document),
    );
    const { doc, editor } = await openPage();
    insertTemplateBlocks(editor, doc, blocks);
    expect(pageIsBlank(doc)).toBe(false);
    editor.undo();
    expect(pageIsBlank(doc)).toBe(true);
  });
});

describe("틀 단추 순서", () => {
  const saved = (
    id: string,
    category: SavedTemplate["category"],
    blocks: unknown[] = [{ type: "paragraph", content: id }],
  ): SavedTemplate => ({
    id,
    name: `틀 ${id}`,
    category,
    blocks,
    by: "u1",
    at: 1,
  });

  it("맞는 정해진 틀, 맞는 저장한 틀, 나머지 정해진 틀, 나머지 저장한 틀 순서다", () => {
    const keys = templateChoices("food", [
      saved("s1", "lodging"),
      saved("s2", "food"),
      saved("s3", null),
      saved("s4", "food"),
    ]).map((choice) => choice.key);
    expect(keys).toEqual([
      "fixed:food",
      "saved:s2",
      "saved:s4",
      "fixed:lodging",
      "fixed:sight",
      "fixed:transport",
      "saved:s1",
      "saved:s3",
    ]);
  });

  it("거르고 나서 블록이 남지 않는 틀은 단추를 두지 않는다", () => {
    const keys = templateChoices("food", [
      saved("photo", "food", [{ type: "image", props: { url: "x" } }]),
    ]).map((choice) => choice.key);
    expect(keys).not.toContain("saved:photo");
  });

  it("저장한 틀 단추로 넣는다", async () => {
    const { doc, editor } = await openPage();
    const choice = templateChoices("food", [saved("s1", "food")]).find(
      (c) => c.kind === "saved",
    );
    if (!choice) throw new Error("저장한 틀 단추가 없다");
    expect(choice.label).toBe("틀 s1");
    expect(insertTemplateChoice(editor, doc, choice)).toBe(true);
    expect(shape(editor.document)).toEqual([
      ["paragraph", "s1"],
      ["paragraph", ""],
    ]);
  });
});
