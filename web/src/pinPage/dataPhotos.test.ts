// @vitest-environment jsdom
import { BlockNoteEditor } from "@blocknote/core";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { pageFragment, seedPage } from "../collab/pinPage";
import { pageEditorOptions } from "./pageEditorOptions";

// 글에 통째로 박힌 사진(data:)은 문서에 넣지 않는다. 글과 바깥 사진, 파일 올리기는 그대로다.

const DATA = `data:image/png;base64,${"A".repeat(200)}`;
const OUTSIDE = "https://example.com/sea.jpg";

// 편집기가 붙여 넣은 HTML을 다시 이벤트로 감싼다. jsdom에는 이 이벤트가 없다.
vi.stubGlobal("ClipboardEvent", class extends Event {});

const opened: { unmount: () => void; el: HTMLElement }[] = [];

afterEach(() => {
  for (const { unmount, el } of opened.splice(0)) {
    unmount();
    el.remove();
  }
});

async function openPage() {
  const doc = new Y.Doc();
  seedPage(doc);
  const onDataPhotoBlocked = vi.fn();
  const uploadFile = vi.fn(() =>
    Promise.resolve("/api/trips/t/photos/uploaded"),
  );
  const editor = BlockNoteEditor.create(
    pageEditorOptions(
      pageFragment(doc),
      { name: "테스트", color: "#2563EB" },
      null,
      {
        uploadFile,
        resolveFileUrl: (url) => Promise.resolve(url),
        onDataPhotoBlocked,
      },
    ),
  );
  const el = document.createElement("div");
  document.body.append(el);
  editor.mount(el);
  opened.push({
    unmount: () => {
      editor.unmount();
    },
    el,
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const view = editor.prosemirrorView;
  if (!view) throw new Error("편집기를 붙였다");
  // jsdom에는 좌표가 없다. 놓은 자리는 빈 단락 안으로 친다.
  vi.spyOn(view, "posAtCoords").mockReturnValue({
    pos: 3,
    inside: 2,
    affinity: 0,
  });
  Object.assign(view, { scrollToSelection: () => undefined });
  return {
    doc,
    editor,
    view,
    onDataPhotoBlocked,
    uploadFile,
    saved: () => pageFragment(doc).toJSON(),
  };
}

/** jsdom에는 DataTransfer가 없다. 편집기가 읽는 것만 흉내 낸다 */
function transfer(data: Record<string, string>, files: File[] = []) {
  return {
    types: [...Object.keys(data), ...(files.length > 0 ? ["Files"] : [])],
    getData: (type: string) => data[type] ?? "",
    files,
    items: files.map((file) => ({
      kind: "file",
      type: file.type,
      getAsFile: () => file,
    })),
  };
}

function send(
  dom: HTMLElement,
  type: "paste" | "drop",
  data: ReturnType<typeof transfer>,
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    [type === "paste" ? "clipboardData" : "dataTransfer"]: data,
    clientX: 10,
    clientY: 10,
  });
  dom.dispatchEvent(event);
}

describe("data: 사진 막기", () => {
  it.each(["paste", "drop"] as const)(
    "%s: HTML의 data: 사진은 빼고 글과 바깥 사진은 넣는다",
    async (type) => {
      const page = await openPage();
      send(
        page.view.dom,
        type,
        transfer({
          "text/html": `<p>광안리 노을</p><img src="${DATA}"><p>돗자리 챙기기</p><img src="${OUTSIDE}">`,
        }),
      );
      expect(page.saved()).toContain("광안리 노을");
      expect(page.saved()).toContain("돗자리 챙기기");
      expect(page.saved()).toContain(OUTSIDE);
      expect(page.saved()).not.toContain("data:image");
      expect(page.onDataPhotoBlocked).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["글 안의 사진", `<p>앞 글 <img src="${DATA}"> 뒷글</p>`],
    [
      "그림 묶음",
      `<p>앞 글</p><figure><img src="${DATA}"></figure><p>뒷글</p>`,
    ],
    ["목록 안", `<ul><li>앞 글<img src="${DATA}"></li><li>뒷글</li></ul>`],
    [
      "맨 앞과 맨 뒤",
      `<img src="${DATA}"><p>앞 글 뒷글</p><img src="${DATA}">`,
    ],
    ["대문자 주소", `<p>앞 글 뒷글</p><img src="DATA:image/png;base64,AAAA">`],
  ])("%s이어도 글이 남는다", async (_name, html) => {
    const page = await openPage();
    send(page.view.dom, "paste", transfer({ "text/html": html }));
    expect(page.saved()).toContain("앞 글");
    expect(page.saved()).toContain("뒷글");
    expect(page.saved()).not.toMatch(/data:/i);
    expect(page.onDataPhotoBlocked).toHaveBeenCalledTimes(1);
  });

  it("다른 페이지에서 복사한 블록과 마크다운의 data: 사진도 뺀다", async () => {
    const copied = await openPage();
    const html = copied.editor.blocksToFullHTML([
      { type: "paragraph", content: "복사한 글" },
      { type: "image", props: { url: DATA } },
    ]);
    const page = await openPage();
    send(page.view.dom, "paste", transfer({ "blocknote/html": html }));
    send(
      page.view.dom,
      "paste",
      transfer({ "text/markdown": `마크다운 글\n\n![사진](${DATA})` }),
    );
    expect(page.saved()).toContain("복사한 글");
    expect(page.saved()).toContain("마크다운 글");
    expect(page.saved()).not.toContain("data:image");
  });

  it("data: 사진만 붙여 넣으면 문서가 바뀌지 않고 안내만 한다", async () => {
    const page = await openPage();
    const before = page.saved();
    send(
      page.view.dom,
      "paste",
      transfer({ "text/html": `<img src="${DATA}">` }),
    );
    expect(page.saved()).toBe(before);
    expect(page.onDataPhotoBlocked).toHaveBeenCalledTimes(1);
  });

  it("사진 패널에 data: 주소를 직접 넣어도 쓰지 않는다", async () => {
    const page = await openPage();
    const first = page.editor.document[0];
    if (!first) throw new Error("빈 페이지에도 블록 하나는 있다");
    const [photo] = page.editor.insertBlocks([{ type: "image" }], first);
    if (!photo) throw new Error("사진 블록을 넣었다");
    page.editor.updateBlock(photo.id, { props: { url: DATA } });
    expect(page.saved()).not.toContain("data:image");
    expect(page.onDataPhotoBlocked).toHaveBeenCalledTimes(1);
    page.editor.updateBlock(photo.id, { props: { url: OUTSIDE } });
    expect(page.saved()).toContain(OUTSIDE);
  });

  it.each(["paste", "drop"] as const)(
    "%s: 사진 파일은 그대로 올린다",
    async (type) => {
      const page = await openPage();
      const file = new File(["x"], "바다.png", { type: "image/png" });
      send(page.view.dom, type, transfer({}, [file]));
      await vi.waitFor(() => {
        expect(page.saved()).toContain("/api/trips/t/photos/uploaded");
      });
      expect(page.uploadFile).toHaveBeenCalledTimes(1);
      expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();
    },
  );

  it("data: 사진이 없는 글은 손대지 않고 안내도 하지 않는다", async () => {
    const page = await openPage();
    send(
      page.view.dom,
      "paste",
      transfer({ "text/html": "<p>data: 라는 글자</p><h2>챙길 것</h2>" }),
    );
    expect(page.saved()).toContain("data: 라는 글자");
    expect(page.saved()).toContain("챙길 것");
    expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();
  });

  it("이미 문서에 든 data: 사진은 남이 보낸 것이어도 화면과 문서를 어긋나게 하지 않는다", async () => {
    const page = await openPage();
    const other = new Y.Doc();
    Y.applyUpdate(other, Y.encodeStateAsUpdate(page.doc));
    const group = pageFragment(other).get(0) as Y.XmlElement;
    const container = new Y.XmlElement("blockContainer");
    container.setAttribute("id", "old-photo");
    const image = new Y.XmlElement("image");
    image.setAttribute("url", DATA);
    container.insert(0, [image]);
    group.insert(group.length, [container]);
    Y.applyUpdate(page.doc, Y.encodeStateAsUpdate(other));
    expect(page.editor.getBlock("old-photo")?.type).toBe("image");
    expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();
    page.editor.removeBlocks(["old-photo"]);
    expect(page.saved()).not.toContain("data:image");
  });

  describe("막기 전에 쓴 페이지의 data: 사진", () => {
    type Page = Awaited<ReturnType<typeof openPage>>;

    /** 다른 기기가 예전에 넣은 사진. 사진은 단락 `parent` 아래에 있다 */
    async function openOldPage() {
      const page = await openPage();
      page.editor.insertBlocks(
        [
          { id: "top", type: "paragraph", content: "맨 위" },
          { id: "parent", type: "paragraph", content: "사진 설명" },
          { id: "bottom", type: "paragraph", content: "맨 아래" },
        ],
        page.editor.document[0]!,
        "before",
      );
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(page.doc));
      const parent = (pageFragment(other).get(0) as Y.XmlElement)
        .toArray()
        .find(
          (node) => (node as Y.XmlElement).getAttribute("id") === "parent",
        ) as Y.XmlElement;
      const image = new Y.XmlElement("image");
      image.setAttribute("url", DATA);
      const container = new Y.XmlElement("blockContainer");
      container.setAttribute("id", "photo");
      container.insert(0, [image]);
      const group = new Y.XmlElement("blockGroup");
      group.insert(0, [container]);
      parent.insert(parent.length, [group]);
      Y.applyUpdate(page.doc, Y.encodeStateAsUpdate(other));
      expect(page.editor.getBlock("photo")?.type).toBe("image");
      return { ...page, other };
    }

    const posOf = (page: Page, id: string) => {
      let found = -1;
      page.view.state.doc.descendants((node, pos) => {
        if (node.attrs.id === id) {
          found = pos;
        }
      });
      return found;
    };

    /** 고른 블록을 끌어 맨 끝 단락에 놓는다 */
    function dragToEnd(page: Page) {
      const at = posOf(page, page.editor.document.at(-1)!.id) + 2;
      vi.spyOn(page.view, "posAtCoords").mockReturnValue({
        pos: at,
        inside: at - 1,
        affinity: 0,
      });
      page.view.dragging = {
        slice: page.view.state.selection.content(),
        move: true,
      };
      send(page.view.dom, "drop", transfer({ "blocknote/html": "" }));
    }

    const photos = (page: Page) => page.saved().split(DATA).length - 1;

    it("사진이 딸린 블록을 끌어 옮겨도 사진이 남고 남에게도 그대로다", async () => {
      const page = await openOldPage();
      const { state } = page.view;
      page.view.dispatch(
        state.tr.setSelection(
          NodeSelection.create(state.doc, posOf(page, "parent")),
        ),
      );
      dragToEnd(page);
      expect(page.saved().indexOf("사진 설명")).toBeGreaterThan(
        page.saved().indexOf("맨 아래"),
      );
      expect(photos(page)).toBe(1);
      expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();

      // 그사이 남이 맨 위 글을 고쳤다. 합치면 둘 다 남는다.
      const top = (pageFragment(page.other).get(0) as Y.XmlElement).get(
        0,
      ) as Y.XmlElement;
      ((top.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, "남이 ");
      Y.applyUpdate(page.doc, Y.encodeStateAsUpdate(page.other));
      Y.applyUpdate(page.other, Y.encodeStateAsUpdate(page.doc));
      expect(page.saved()).toContain("남이 맨 위");
      expect(photos(page)).toBe(1);
      expect(pageFragment(page.other).toJSON()).toBe(page.saved());
    });

    it("사진을 끼고 여러 블록을 끌어도 사진이 남는다", async () => {
      const page = await openOldPage();
      const { state } = page.view;
      page.view.dispatch(
        state.tr.setSelection(
          TextSelection.create(
            state.doc,
            posOf(page, "top") + 2,
            posOf(page, "bottom") + 3,
          ),
        ),
      );
      dragToEnd(page);
      expect(photos(page)).toBe(1);
      expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();
    });

    it("위아래로 옮길 수 있다", async () => {
      const page = await openOldPage();
      page.editor.setTextCursorPosition("parent");
      page.editor.moveBlocksUp();
      expect(page.editor.document[0]?.id).toBe("parent");
      expect(photos(page)).toBe(1);
      expect(page.onDataPhotoBlocked).not.toHaveBeenCalled();
    });

    it("복사해 붙이는 사진은 이 페이지에 있던 것이어도 뺀다", async () => {
      const page = await openOldPage();
      send(
        page.view.dom,
        "paste",
        transfer({ "text/html": `<p>붙인 글</p><img src="${DATA}">` }),
      );
      expect(page.saved()).toContain("붙인 글");
      expect(photos(page)).toBe(1);
      expect(page.onDataPhotoBlocked).toHaveBeenCalledTimes(1);
    });
  });
});
