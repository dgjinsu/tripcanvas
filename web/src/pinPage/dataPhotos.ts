import { createExtension } from "@blocknote/core";
import { Fragment, Slice, type Node } from "prosemirror-model";
import { Plugin, type Transaction } from "prosemirror-state";
import { ySyncPluginKey } from "y-prosemirror";

// 글에 통째로 박힌 사진(`data:` 주소)을 페이지에 넣지 않는다.
// 넣으면 사진 바이트가 문서에 그대로 들어간다. 변경 하나가 실시간 서버의 한도를 넘으면 그 문서의 연결이
// 계속 끊긴다. 사진은 올리기로만 넣고 문서에는 주소만 둔다(결정 0034).

/** 사진을 뺐을 때의 화면 글 */
export const DATA_PHOTO_BLOCKED =
  "글에 들어 있던 사진은 빼고 넣었어요. 사진은 올리기로 넣어 주세요.";

const DATA_URL = /^\s*data:/i;

function isDataPhoto(node: Node): boolean {
  const url: unknown = node.attrs.url;
  return typeof url === "string" && DATA_URL.test(url);
}

/** 조각에서 `data:` 사진을 뺀다. 뺄 것이 없으면 받은 조각을 그대로 돌려준다 */
function withoutDataPhotos(content: Fragment): Fragment {
  const kept: Node[] = [];
  let changed = false;
  content.forEach((node) => {
    if (isDataPhoto(node)) {
      changed = true;
      return;
    }
    const inner = withoutDataPhotos(node.content);
    if (inner === node.content) {
      kept.push(node);
      return;
    }
    changed = true;
    // 사진만 있던 블록은 블록째 뺀다. 아래에 딸린 글이 있으면 빈 단락을 세워 그 글을 살린다.
    if (node.type.name === "blockContainer") {
      if (inner.firstChild?.type.name === "blockGroup") {
        const paragraph = node.type.schema.nodes.paragraph?.create();
        kept.push(
          node.copy(paragraph ? Fragment.from(paragraph).append(inner) : inner),
        );
        return;
      }
    }
    if (inner.childCount > 0) {
      kept.push(node.copy(inner));
    }
  });
  return changed ? Fragment.from(kept) : content;
}

/** 붙여 넣거나 끌어다 놓은 조각에서 `data:` 사진만 뺀다. 글은 그대로 둔다 */
export function stripDataPhotos(slice: Slice): Slice {
  const content = withoutDataPhotos(slice.content);
  if (content === slice.content) {
    return slice;
  }
  // 앞뒤 블록이 빠지면 열린 깊이가 남은 조각보다 깊을 수 있다.
  const deepest = Slice.maxOpen(content);
  return new Slice(
    content,
    Math.min(slice.openStart, deepest.openStart),
    Math.min(slice.openEnd, deepest.openEnd),
  );
}

/** 이 변경이 `data:` 사진을 새로 넣는가. 사진 패널에 주소를 직접 넣는 길을 막는다 */
function addsDataPhoto(transaction: Transaction): boolean {
  return transaction.steps.some((step) => {
    const { slice, attr, value } = step as {
      slice?: unknown;
      attr?: unknown;
      value?: unknown;
    };
    if (attr === "url" && typeof value === "string" && DATA_URL.test(value)) {
      return true;
    }
    let found = false;
    if (slice instanceof Slice) {
      slice.content.descendants((node) => {
        found ||= isDataPhoto(node);
        return !found;
      });
    }
    return found;
  });
}

/**
 * `data:` 사진을 막는 편집기 확장. 막으면 `onBlocked`를 부른다.
 * 남에게서 온 변경과 되돌리기는 막지 않는다. 막으면 이 화면만 문서와 달라진다.
 */
export function blockDataPhotos(onBlocked: () => void) {
  return createExtension({
    key: "blockDataPhotos",
    prosemirrorPlugins: [
      new Plugin({
        props: {
          transformPasted: (slice) => {
            const safe = stripDataPhotos(slice);
            if (safe !== slice) {
              onBlocked();
            }
            return safe;
          },
        },
        filterTransaction: (transaction) => {
          if (
            !transaction.docChanged ||
            transaction.getMeta(ySyncPluginKey) !== undefined ||
            !addsDataPhoto(transaction)
          ) {
            return true;
          }
          onBlocked();
          return false;
        },
      }),
    ],
  });
}
