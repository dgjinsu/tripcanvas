import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  observePage,
  pageFragment,
  pageHasContent,
  pageIsBlank,
  PAGE_SEED_CLIENT_ID,
  seedPage,
} from "./pinPage";

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}

describe("seedPage", () => {
  it("두 기기가 따로 넣은 씨앗은 blockGroup 하나로 합쳐진다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    seedPage(a);
    seedPage(b);
    sync(a, b);

    expect(pageFragment(a).length).toBe(1);
    expect(pageFragment(a).toJSON()).toBe(pageFragment(b).toJSON());
    const group = pageFragment(a).get(0) as Y.XmlElement;
    expect(group.nodeName).toBe("blockGroup");
    expect((group.get(0) as Y.XmlElement).nodeName).toBe("blockContainer");
  });

  it("씨앗을 다시 넣어도 아무것도 바뀌지 않는다", () => {
    const doc = new Y.Doc();
    seedPage(doc);
    const before = Y.encodeStateVector(doc);
    const updates: Uint8Array[] = [];
    doc.on("update", (update: Uint8Array) => updates.push(update));

    seedPage(doc);

    expect(updates).toEqual([]);
    expect(Y.encodeStateVector(doc)).toEqual(before);
  });

  it("씨앗 뒤에 쓴 글은 씨앗을 늦게 받은 기기에서도 남는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    seedPage(a);
    const group = pageFragment(a).get(0) as Y.XmlElement;
    group.insert(1, [new Y.XmlElement("blockcontainer")]);
    sync(a, b);
    seedPage(b);

    expect((pageFragment(b).get(0) as Y.XmlElement).length).toBe(2);
  });

  it("씨앗은 고정한 clientID로 짓고 문서의 clientID는 바꾸지 않는다", () => {
    const doc = new Y.Doc();
    const clientId = doc.clientID;
    seedPage(doc);
    expect(doc.clientID).toBe(clientId);
    expect([...Y.decodeStateVector(Y.encodeStateVector(doc)).keys()]).toEqual([
      PAGE_SEED_CLIENT_ID,
    ]);
  });
});

describe("pageHasContent", () => {
  it("빈 문서와 씨앗만 든 문서는 내용이 없다", () => {
    const doc = new Y.Doc();
    expect(pageHasContent(doc)).toBe(false);
    seedPage(doc);
    expect(pageHasContent(doc)).toBe(false);
  });

  it("씨앗 말고 누가 쓴 항목이 있으면 내용이 있다", () => {
    const doc = new Y.Doc();
    seedPage(doc);
    const group = pageFragment(doc).get(0) as Y.XmlElement;
    group.insert(1, [new Y.XmlElement("blockContainer")]);
    expect(pageHasContent(doc)).toBe(true);
  });
});

describe("pageIsBlank", () => {
  /** 씨앗 아래에 블록 하나를 더한 페이지 */
  function pageWith(type: string, text?: string) {
    const doc = new Y.Doc();
    seedPage(doc);
    const container = new Y.XmlElement("blockContainer");
    const block = new Y.XmlElement(type);
    (pageFragment(doc).get(0) as Y.XmlElement).insert(1, [container]);
    container.insert(0, [block]);
    if (text !== undefined) {
      block.insert(0, [new Y.XmlText(text)]);
    }
    return { doc, block };
  }

  it("빈 문서, 씨앗만 든 문서, 빈 줄이 여럿인 문서는 비었다", () => {
    const doc = new Y.Doc();
    expect(pageIsBlank(doc)).toBe(true);
    seedPage(doc);
    expect(pageIsBlank(doc)).toBe(true);
    expect(pageIsBlank(pageWith("paragraph").doc)).toBe(true);
    expect(pageIsBlank(pageWith("paragraph", "").doc)).toBe(true);
  });

  it("글자가 있거나 글이 아닌 블록이 있으면 비지 않았다", () => {
    expect(pageIsBlank(pageWith("paragraph", "메모").doc)).toBe(false);
    for (const type of ["heading", "checkListItem", "image", "divider"]) {
      expect(pageIsBlank(pageWith(type).doc), type).toBe(false);
    }
  });

  it("글을 모두 지우면 다시 비고, 바뀔 때마다 알린다", () => {
    const { doc, block } = pageWith("paragraph", "메모");
    const changed = vi.fn();
    const stop = observePage(doc, changed);
    (block.get(0) as Y.XmlText).delete(0, 2);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(pageIsBlank(doc)).toBe(true);
    stop();
    (block.get(0) as Y.XmlText).insert(0, "새 글");
    expect(changed).toHaveBeenCalledTimes(1);
  });
});
