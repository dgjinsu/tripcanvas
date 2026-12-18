import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { pagePhotoIds } from "./pagePhotos";
import { pageFragment, seedPage } from "./pinPage";

// 핀 페이지의 사진 블록에서 이 여행의 사진 id를 읽는다(결정 0034, 0082).

const TRIP = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const P2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const P3 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3";

/** BlockNote가 쓰는 모양: blockGroup > blockContainer > image(url) */
function addImage(doc: Y.Doc, url: string, nested = false) {
  doc.transact(() => {
    const group = pageFragment(doc).get(0) as Y.XmlElement;
    const container = new Y.XmlElement("blockContainer");
    const image = new Y.XmlElement("image");
    group.push([container]);
    container.insert(0, [image]);
    image.setAttribute("url", url);
    if (nested) {
      const inner = new Y.XmlElement("blockGroup");
      container.push([inner]);
      const child = new Y.XmlElement("blockContainer");
      inner.insert(0, [child]);
      const deep = new Y.XmlElement("image");
      child.insert(0, [deep]);
      deep.setAttribute("url", `/api/trips/${TRIP}/photos/${P3}`);
    }
  });
}

describe("pagePhotoIds", () => {
  it("페이지 차례대로 이 여행의 사진만 한 번씩 읽는다. 안에 든 블록의 사진도 읽는다", () => {
    const doc = new Y.Doc();
    seedPage(doc);
    addImage(doc, `/api/trips/${TRIP}/photos/${P1}`);
    addImage(doc, "https://example.com/a.jpg");
    addImage(doc, `/api/trips/${OTHER}/photos/${P2}`);
    addImage(doc, `/api/trips/${TRIP}/photos/${P2.toUpperCase()}`, true);
    addImage(doc, `/api/trips/${TRIP}/photos/${P1}`);

    expect(pagePhotoIds(doc, TRIP)).toEqual([P1, P2, P3]);
  });

  it("두 기기가 따로 넣은 사진도 합치면 둘 다 읽는다. 읽기는 문서를 바꾸지 않는다", () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    seedPage(a);
    seedPage(b);
    addImage(a, `/api/trips/${TRIP}/photos/${P1}`);
    addImage(b, `/api/trips/${TRIP}/photos/${P2}`);
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    const before = Y.encodeStateVector(a);

    const fromA = pagePhotoIds(a, TRIP);
    expect(fromA.sort()).toEqual([P1, P2].sort());
    expect(pagePhotoIds(b, TRIP).sort()).toEqual(fromA.sort());
    expect(Y.encodeStateVector(a)).toEqual(before);
  });

  it("블록을 아주 깊이 넣은 페이지도 읽는다", () => {
    const doc = new Y.Doc();
    seedPage(doc);
    doc.transact(() => {
      let parent = pageFragment(doc).get(0) as Y.XmlElement;
      for (let i = 0; i < 20_000; i += 1) {
        const child = new Y.XmlElement("blockGroup");
        parent.insert(0, [child]);
        parent = child;
      }
      const image = new Y.XmlElement("image");
      parent.insert(0, [image]);
      image.setAttribute("url", `/api/trips/${TRIP}/photos/${P1}`);
    });

    expect(pagePhotoIds(doc, TRIP)).toEqual([P1]);
  });

  it("빈 페이지는 사진이 없다", () => {
    const doc = new Y.Doc();
    seedPage(doc);
    expect(pagePhotoIds(doc, TRIP)).toEqual([]);
  });
});
