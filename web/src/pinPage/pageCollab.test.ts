// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  PAGE_SEED_BLOCK_ID,
  PAGE_SEED_CLIENT_ID,
  pageFragment,
  seedPage,
} from "../collab/pinPage";
import { pageEditorOptions } from "./pageEditorOptions";
import { pageSchema } from "./pageSchema";

// 두 사람이 같은 핀 페이지를 고치는 장면을 문서 두 개로 흉내 낸다(docs/realtime.md의 '테스트').
// 화면과 같은 스키마, 조각, 씨앗으로 BlockNote 편집기를 띄워 블록을 쓴다.

const editors: {
  editor: BlockNoteEditor<typeof pageSchema.blockSchema>;
  el: HTMLElement;
}[] = [];

afterEach(() => {
  for (const { editor, el } of editors.splice(0)) {
    editor.unmount();
    el.remove();
  }
});

/** 화면처럼 씨앗을 넣은 새 페이지 문서 */
function newPage() {
  const doc = new Y.Doc();
  seedPage(doc);
  return doc;
}

function openPage(doc: Y.Doc) {
  // 화면과 같은 설정으로 띄운다.
  const editor = BlockNoteEditor.create(
    pageEditorOptions(
      pageFragment(doc),
      { name: "테스트", color: "#2563EB" },
      null,
    ),
  );
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  editors.push({ editor, el });
  return editor;
}

function texts(editor: BlockNoteEditor<typeof pageSchema.blockSchema>) {
  return editor.document.map((block) => [
    block.type,
    (Array.isArray(block.content) ? block.content : [])
      .map((c) => ("text" in c ? c.text : ""))
      .join(""),
  ]);
}

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

describe("핀 페이지 동시 편집", () => {
  it("빈 페이지를 두 사람이 따로 처음 고쳐도 두 사람의 글이 모두 남는다", async () => {
    const a = newPage();
    const b = newPage();
    const editorA = openPage(a);
    const editorB = openPage(b);
    // 편집기는 붙인 다음 차례에 문서를 처음 그린다.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const firstA = editorA.document[0];
    const firstB = editorB.document[0];
    if (!firstA || !firstB) throw new Error("빈 페이지에도 블록 하나는 있다");
    editorA.updateBlock(firstA, { content: "진수가 쓴 글" });
    editorB.insertBlocks(
      [{ type: "checkListItem", content: "민지가 쓴 할 일" }],
      firstB,
      "after",
    );
    sync(a, b);

    const merged = texts(editorA).map(([, text]) => text);
    expect(merged).toEqual(
      expect.arrayContaining(["진수가 쓴 글", "민지가 쓴 할 일"]),
    );
    expect(texts(editorA)).toEqual(texts(editorB));
    expect(pageFragment(a).length).toBe(1);
  });

  it("첫 편집은 씨앗 단락에 쓰고 씨앗을 지우지 않는다", async () => {
    const doc = newPage();
    const editor = openPage(doc);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const first = editor.document[0];
    if (!first) throw new Error("빈 페이지에도 블록 하나는 있다");
    expect(first.id).toBe(PAGE_SEED_BLOCK_ID);
    editor.updateBlock(first, { content: "첫 줄" });
    const group = pageFragment(doc).get(0) as Y.XmlElement;
    expect(pageFragment(doc).length).toBe(1);
    expect(group._item?.id.client).toBe(PAGE_SEED_CLIENT_ID);
    expect(group._item?.deleted).toBe(false);
    expect(texts(editor)).toEqual([["paragraph", "첫 줄"]]);
  });

  it("되돌리기는 내 편집만 되돌리고 씨앗과 남의 블록은 남긴다", async () => {
    const a = newPage();
    const b = newPage();
    const editorA = openPage(a);
    const editorB = openPage(b);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const firstA = editorA.document[0];
    const firstB = editorB.document[0];
    if (!firstA || !firstB) throw new Error("빈 페이지에도 블록 하나는 있다");
    editorA.updateBlock(firstA, { content: "진수 메모" });
    editorB.insertBlocks(
      [{ type: "paragraph", content: "민지 메모" }],
      firstB,
      "after",
    );
    sync(a, b);
    expect(editorA.undo()).toBe(true);
    sync(a, b);
    expect(texts(editorA)).toEqual([
      ["paragraph", ""],
      ["paragraph", "민지 메모"],
    ]);
    expect(texts(editorB)).toEqual(texts(editorA));
    expect(pageFragment(a).length).toBe(1);
    expect((pageFragment(a).get(0) as Y.XmlElement)._item?.id.client).toBe(
      PAGE_SEED_CLIENT_ID,
    );
  });

  it("되돌리기는 하나만 쓴다. ProseMirror history를 끈다", () => {
    const editor = openPage(newPage());
    const keys = editor.prosemirrorState.plugins.map(
      (plugin) => (plugin as unknown as { key: string }).key,
    );
    expect(keys.some((key) => key.startsWith("history$"))).toBe(false);
    expect(keys.some((key) => key.startsWith("y-undo$"))).toBe(true);
  });

  it("두 사람이 끊긴 채 각자 쓴 블록이 합친 뒤 모두 남고, 두 문서가 같아진다", () => {
    const a = newPage();
    const b = newPage();
    const editorA = openPage(a);
    const first = editorA.document[0];
    if (!first) throw new Error("빈 페이지에도 블록 하나는 있다");
    editorA.updateBlock(first, { content: "광안리 메모" });
    sync(a, b);
    const editorB = openPage(b);
    expect(texts(editorB)).toEqual([["paragraph", "광안리 메모"]]);

    // 연결이 끊긴 채 각자 고친다.
    const last = (e: typeof editorA) => {
      const block = e.document.at(-1);
      if (!block) throw new Error("블록이 없다");
      return block;
    };
    editorA.insertBlocks(
      [{ type: "checkListItem", content: "노을 시간 확인하기" }],
      last(editorA),
      "after",
    );
    editorB.insertBlocks(
      [{ type: "heading", content: "챙길 것" }],
      last(editorB),
      "after",
    );
    sync(a, b);

    const merged = texts(editorA);
    expect(merged).toEqual(texts(editorB));
    expect(merged).toEqual(
      expect.arrayContaining([
        ["paragraph", "광안리 메모"],
        ["checkListItem", "노을 시간 확인하기"],
        ["heading", "챙길 것"],
      ]),
    );
    expect(pageFragment(a).toJSON()).toBe(pageFragment(b).toJSON());
  });

  it("같은 블록의 글을 동시에 고쳐도 두 사람의 글자가 모두 남는다", () => {
    const a = newPage();
    const b = newPage();
    const editorA = openPage(a);
    const block = editorA.document[0];
    if (!block) throw new Error("블록이 없다");
    editorA.updateBlock(block, { content: "돗자리" });
    sync(a, b);
    const editorB = openPage(b);

    editorA.insertInlineContent(" 챙기기");
    editorB.setTextCursorPosition(editorB.document[0] ?? block, "start");
    editorB.insertInlineContent("꼭 ");
    sync(a, b);

    const [text] = texts(editorA).map(([, t]) => t);
    expect(text).toContain("꼭 ");
    expect(text).toContain(" 챙기기");
    expect(texts(editorA)).toEqual(texts(editorB));
  });

  it("사진·파일 블록은 페이지에 넣을 수 없다", () => {
    expect(Object.keys(pageSchema.blockSpecs)).not.toEqual(
      expect.arrayContaining(["image"]),
    );
    for (const type of ["image", "video", "audio", "file"]) {
      expect(type in pageSchema.blockSpecs, type).toBe(false);
    }
  });
});
