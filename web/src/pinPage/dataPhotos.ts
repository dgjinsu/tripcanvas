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

const NONE: ReadonlySet<string> = new Set();

/** `data:` 사진이면 그 주소, 아니면 null */
function dataPhotoUrl(node: Node): string | null {
  const url: unknown = node.attrs.url;
  return typeof url === "string" && DATA_URL.test(url) ? url : null;
}

/** 이 문서에 이미 든 `data:` 사진의 주소. 막기 전에 쓴 페이지에 있을 수 있다 */
function dataPhotosIn(doc: Node): ReadonlySet<string> {
  const urls = new Set<string>();
  doc.descendants((node) => {
    const url = dataPhotoUrl(node);
    if (url !== null) {
      urls.add(url);
    }
  });
  return urls;
}

/** 조각에서 `data:` 사진을 뺀다. 뺄 것이 없으면 받은 조각을 그대로 돌려준다 */
function withoutDataPhotos(
  content: Fragment,
  keep: ReadonlySet<string>,
): Fragment {
  const kept: Node[] = [];
  let changed = false;
  content.forEach((node) => {
    const url = dataPhotoUrl(node);
    if (url !== null && !keep.has(url)) {
      changed = true;
      return;
    }
    const inner = withoutDataPhotos(node.content, keep);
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

/**
 * 붙여 넣거나 끌어다 놓은 조각에서 `data:` 사진만 뺀다. 글은 그대로 둔다.
 * `keep`에 든 주소는 빼지 않는다
 */
export function stripDataPhotos(
  slice: Slice,
  keep: ReadonlySet<string> = NONE,
): Slice {
  const content = withoutDataPhotos(slice.content, keep);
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

/**
 * 이 변경이 문서에 없던 `data:` 사진을 넣는가. 사진 패널에 주소를 직접 넣는 길을 막는다.
 * 이미 있던 사진을 옮기는 것은 지우고 다시 넣는 변경이라 막지 않는다
 */
function addsDataPhoto(transaction: Transaction): boolean {
  let known: ReadonlySet<string> | null = null;
  const isNew = (url: string) => {
    known ??= dataPhotosIn(transaction.before);
    return !known.has(url);
  };
  return transaction.steps.some((step) => {
    const { slice, attr, value } = step as {
      slice?: unknown;
      attr?: unknown;
      value?: unknown;
    };
    if (attr === "url" && typeof value === "string" && DATA_URL.test(value)) {
      return isNew(value);
    }
    let found = false;
    if (slice instanceof Slice) {
      slice.content.descendants((node) => {
        const url = dataPhotoUrl(node);
        found ||= url !== null && isNew(url);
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
          transformPasted: (slice, view) => {
            // 편집기 안에서 블록을 끌어 옮길 때도 온다. 그때 빼면 원래 있던 사진이 모두에게서 지워진다.
            const safe = stripDataPhotos(
              slice,
              view.dragging ? dataPhotosIn(view.state.doc) : NONE,
            );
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
