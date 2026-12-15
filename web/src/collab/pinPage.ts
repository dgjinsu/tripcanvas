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
