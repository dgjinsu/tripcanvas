import * as Y from "yjs";

// 핀 페이지 문서 `page:{여행 id}:{핀 id}`(결정 0028, docs/realtime.md의 '핀 페이지').
// 내용은 BlockNote가 이 조각 하나에 블록으로 쓴다. 다른 최상위 값은 두지 않는다.
// 카카오에서 찾은 주소·전화·이름은 여기에 쓰지 않는다(결정 0007). 페이지 머리에 그때그때 보여 준다.

/** BlockNote 블록을 담는 최상위 XML 조각의 이름. 바꾸면 저장된 페이지를 읽지 못한다 */
export const PAGE_FRAGMENT = "document-store";

/** 최상위 조각은 이름으로 꺼낼 때 생기고 모든 문서에서 같은 조각으로 합쳐진다. 동시에 처음 열어도 사라지지 않는다 */
export function pageFragment(doc: Y.Doc): Y.XmlFragment {
  return doc.getXmlFragment(PAGE_FRAGMENT);
}

/*
 * 씨앗. BlockNote는 조각 안에 `blockGroup` 하나를 두고 그 안에 블록을 쓴다.
 * 빈 페이지를 두 사람이 따로 처음 고치면 각자 `blockGroup`을 만든다. 합치면 둘이 되는데,
 * 편집기 규칙은 하나만 받아서 y-prosemirror가 한쪽을 통째로 지운다. 한 사람이 쓴 글이 모두 사라진다(원칙 4).
 * 그래서 모든 기기가 문서를 만들자마자 똑같은 씨앗 업데이트를 넣는다. 고정한 clientID와 같은 내용으로 지은
 * 항목이라 여러 기기가 넣어도 같은 항목 하나로 합쳐진다. 아무도 `blockGroup`을 따로 만들지 않는다(결정 0028).
 * 씨앗의 내용, 순서, clientID를 바꾸면 이미 저장된 페이지와 합쳐지지 않는다. 바꾸지 않는다.
 */

/** 씨앗을 짓는 clientID. 브라우저의 clientID는 무작위 32비트라서 겹칠 가능성은 무시한다 */
export const PAGE_SEED_CLIENT_ID = 1;
/** 첫 블록의 id. 블록 id는 문서 안에서만 겹치지 않으면 된다 */
export const PAGE_SEED_BLOCK_ID = "00000000-0000-4000-8000-000000000000";

let seedUpdate: Uint8Array | null = null;

/**
 * 빈 첫 블록 하나를 담은 `blockGroup`. BlockNote가 빈 편집기에서 처음 쓰는 모양과 같다.
 * 이름은 BlockNote 노드 이름 그대로다(대소문자를 지킨다). 이름이나 속성이 편집기 규칙에 맞지 않으면
 * 편집기가 씨앗을 지우고 새로 만든다. 그러면 씨앗을 넣지 않은 것과 같다.
 */
export function pageSeedUpdate(): Uint8Array {
  if (seedUpdate === null) {
    const seed = new Y.Doc();
    seed.clientID = PAGE_SEED_CLIENT_ID;
    seed.transact(() => {
      const group = new Y.XmlElement("blockGroup");
      const container = new Y.XmlElement("blockContainer");
      const paragraph = new Y.XmlElement("paragraph");
      pageFragment(seed).insert(0, [group]);
      group.insert(0, [container]);
      container.setAttribute("id", PAGE_SEED_BLOCK_ID);
      container.insert(0, [paragraph]);
      paragraph.setAttribute("backgroundColor", "default");
      paragraph.setAttribute("textAlignment", "left");
      paragraph.setAttribute("textColor", "default");
    });
    seedUpdate = Y.encodeStateAsUpdate(seed);
    seed.destroy();
  }
  return seedUpdate;
}

/**
 * 페이지 문서에 씨앗을 넣는다. 편집기를 붙이기 전, 문서를 만들자마자 부른다.
 * 이미 들어 있으면 아무것도 바뀌지 않는다. 되돌리기에 들어가지 않게 출처를 따로 둔다.
 */
export function seedPage(doc: Y.Doc): void {
  Y.applyUpdate(doc, pageSeedUpdate(), PAGE_SEED_ORIGIN);
}

/** 씨앗을 넣을 때의 출처. 편집기의 되돌리기는 자기 출처만 담는다 */
export const PAGE_SEED_ORIGIN = Symbol("page-seed");

/**
 * 씨앗 말고 누군가 쓴 내용이 있다. 기기 저장본을 읽은 뒤 이것이 거짓이면 이 기기에 저장본이 없는 것이다.
 * 그때는 서버와 맞출 때까지 편집기를 띄우지 않는다. 씨앗만 보고 쓴 글은 서버 쪽에서 지운 씨앗 단락에
 * 들어가 사라질 수 있기 때문이다(결정 0028).
 * 지우기는 상태 벡터에 남지 않지만, 편집기는 블록을 지울 때도 빈 단락을 새로 넣어 항목을 남긴다.
 */
export function pageHasContent(doc: Y.Doc): boolean {
  for (const client of Y.decodeStateVector(Y.encodeStateVector(doc)).keys()) {
    if (client !== PAGE_SEED_CLIENT_ID) {
      return true;
    }
  }
  return false;
}

/** 빈 페이지에도 있을 수 있는 노드. 이것만 있고 글자가 없으면 빈 페이지다 */
const BLANK_NODES: ReadonlySet<string> = new Set([
  "blockGroup",
  "blockContainer",
  "paragraph",
]);

function isBlankNode(node: unknown): boolean {
  if (node instanceof Y.XmlText) {
    return node.length === 0;
  }
  return (
    node instanceof Y.XmlElement &&
    BLANK_NODES.has(node.nodeName) &&
    node.toArray().every(isBlankNode)
  );
}

/**
 * 페이지에 글도, 글이 아닌 블록도 없다. 빈 줄은 여럿이어도 빈 페이지다.
 * 제목이나 체크 칸은 비어 있어도 누가 쓰기 시작한 것으로 본다.
 * 편집기가 아니라 문서를 본다. 편집기는 붙인 다음 차례에 처음 그려서, 그 전에는 글이 있는 페이지도 비어 보인다.
 */
export function pageIsBlank(doc: Y.Doc): boolean {
  return pageFragment(doc).toArray().every(isBlankNode);
}

/** 페이지 내용이 바뀔 때마다 부른다. 돌려준 함수를 부르면 멈춘다 */
export function observePage(doc: Y.Doc, listener: () => void): () => void {
  const fragment = pageFragment(doc);
  fragment.observeDeep(listener);
  return () => fragment.unobserveDeep(listener);
}
