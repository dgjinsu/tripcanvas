import * as Y from "yjs";
import { isTripPhotoUrl } from "../photos/photoUrls";
import { pageFragment } from "./pinPage";

// 핀 페이지 문서에서 이 여행에 올린 사진을 읽는다(결정 0034, 0082). 읽기만 한다. 페이지 문서에는 쓰지 않는다.
// BlockNote는 사진 블록을 `image` 요소로 쓰고 주소를 `url` 속성에 둔다. 다른 블록 안에 들어간 사진도 찾는다.

/** BlockNote 사진 블록의 노드 이름. pageSchema.ts의 기본 `image` 블록이다 */
const IMAGE_NODE = "image";

/**
 * 페이지에 나온 차례대로 이 여행의 사진 id. 같은 사진은 한 번이다.
 * 바깥 사진 주소와 다른 여행의 사진은 뺀다. 기록에 공개할 수 있는 것은 이 여행에 올린 사진뿐이다.
 */
export function pagePhotoIds(doc: Y.Doc, tripId: string): string[] {
  const ids: string[] = [];
  // 재귀하지 않는다. 블록을 아주 깊이 넣은 페이지에서도 스택이 넘치지 않는다.
  const stack: (Y.XmlElement | Y.XmlFragment)[] = [pageFragment(doc)];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node instanceof Y.XmlElement && node.nodeName === IMAGE_NODE) {
      const url: unknown = node.getAttribute("url");
      if (typeof url === "string" && isTripPhotoUrl(url, tripId)) {
        const id = url.slice(url.lastIndexOf("/") + 1).toLowerCase();
        if (!ids.includes(id)) {
          ids.push(id);
        }
      }
    }
    // 거꾸로 쌓아야 페이지에 나온 차례로 꺼낸다
    const children = node.toArray();
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const child = children[i];
      if (child instanceof Y.XmlElement) {
        stack.push(child);
      }
    }
  }
  return ids;
}
