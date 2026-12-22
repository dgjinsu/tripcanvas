import * as Y from "yjs";

// 핀 페이지에 여러 블록을 한 번에 넣은 단계(틀 넣기)의 되돌리기(결정 0055).
// y-prosemirror는 넣은 블록을 그대로 지운다. 그사이 남이 그 블록에 쓴 글도 함께 사라진다.
// 그래서 그 단계를 되돌릴 때만 지울 항목을 거른다. 다른 되돌리기는 건드리지 않는다.
// 다른 단계까지 거르면 바꾼 블록은 남고 옛 블록이 되살아나서, 편집기가 그 줄을 통째로 지운다.
//
// 남의 글인지는 쓴 기기가 아니라 "그 단계가 만든 항목이 아닌가"로 본다.
// - 내가 지웠다가 되돌려 살린 남의 글은 내 기기가 쓴 항목이 된다.
// - 내가 틀에 쓴 글은 더 나중 단계라서, 이 단계를 되돌릴 때는 이미 빠져 있다.

type StackItem = Y.UndoManager["undoStack"][number];
/** Yjs 조각 아무거나 */
type AnyType = Y.ContentType["type"];

function elementOf(item: Y.Item): AnyType | null {
  return item.content instanceof Y.ContentType ? item.content.type : null;
}

/** 이 단계가 만든 항목. 지웠다가 되돌려 살린 것은 살아난 항목으로 센다. 지워진 것은 뺀다 */
function itemsMadeBy(step: StackItem, doc: Y.Doc): Set<Y.Item> {
  const made = new Set<Y.Item>();
  step.insertions.clients.forEach((ranges, client) => {
    const structs = doc.store.clients.get(client) ?? [];
    for (const { clock, len } of ranges) {
      for (
        let i = Y.findIndexSS(structs, clock);
        i < structs.length && (structs[i]?.id.clock ?? 0) < clock + len;
        i++
      ) {
        let item: unknown = structs[i];
        while (item instanceof Y.Item && item.redone !== null) {
          item = Y.getItem(doc.store, item.redone);
        }
        if (item instanceof Y.Item && !item.deleted) {
          made.add(item);
        }
      }
    }
  });
  return made;
}

function liveChildren(type: AnyType): Y.Item[] {
  const children: Y.Item[] = [];
  for (let item = type._start; item !== null; item = item.right) {
    if (!item.deleted && item.countable) {
      children.push(item);
    }
  }
  return children;
}

function nodeName(item: Y.Item): string | null {
  const type = elementOf(item);
  return type instanceof Y.XmlElement ? type.nodeName : null;
}

/** 블록의 글이 든 노드(단락, 제목, 체크 칸). 딸린 블록을 담는 `blockGroup`은 아니다 */
function contentOf(block: Y.Item): Y.Item | undefined {
  const type = elementOf(block);
  return type
    ? liveChildren(type).find((child) => nodeName(child) !== "blockGroup")
    : undefined;
}

/** 이 단계를 되돌릴 때 지우지 않을 항목 */
function itemsToKeep(step: StackItem, doc: Y.Doc): Set<Y.Item> {
  const made = itemsMadeBy(step, doc);
  const keep = new Set<Y.Item>();

  /** 이 단계가 만들지 않은 글이나 블록이 안에 있다. 글이 비워진 글 칸은 세지 않는다 */
  const hasOthers = (item: Y.Item): boolean => {
    const type = elementOf(item);
    if (type === null) {
      return !made.has(item);
    }
    if (!made.has(item) && !(type instanceof Y.XmlText)) {
      return true;
    }
    return liveChildren(type).some(hasOthers);
  };
  /** 노드와 그 안의 노드를 모두 남긴다. 글자는 남기지 않아서 이 단계가 넣은 글은 빠진다 */
  const keepTree = (item: Y.Item) => {
    const type = elementOf(item);
    if (type !== null) {
      keep.add(item);
      liveChildren(type).forEach(keepTree);
    }
  };
  const keepBlock = (block: Y.Item) => {
    keep.add(block);
    // 글이 든 노드가 없는 블록은 편집기가 통째로 지운다. 딸린 블록에만 남의 글이 있어도 남긴다.
    const content = contentOf(block);
    if (content && nodeName(content) === "table") {
      // 표는 줄과 칸을 통째로 남긴다. 남의 글이 든 칸만 남기면 줄마다 칸 수가 달라진다.
      // 줄과 칸이 없는 표는 편집기 규칙에 맞지 않아 씨앗째 지워진다(결정 0101).
      keepTree(content);
    } else if (content) {
      keep.add(content);
      // 글 칸도 남긴다. 지우면 남이 새 글 칸에 쓰고, 다시 하기로 옛 글 칸이 돌아와 둘이 뒤섞인다.
      const inside = elementOf(content);
      for (const child of inside ? liveChildren(inside) : []) {
        if (elementOf(child) instanceof Y.XmlText) {
          keep.add(child);
        }
      }
    }
  };

  const groups = new Set<AnyType>();
  for (const item of made) {
    if (nodeName(item) === "blockContainer") {
      if (hasOthers(item)) {
        keepBlock(item);
      }
      groups.add(item.parent as AnyType);
    } else if (elementOf(item) !== null && hasOthers(item)) {
      keep.add(item);
    }
  }

  // 남이 빈 줄을 지웠으면 블록이 하나도 남지 않을 수 있다. 빈 `blockGroup`은 편집기 규칙에 맞지 않아서
  // 편집기가 씨앗째 지운다(결정 0028). 글 블록 하나를 빈 줄로 남긴다.
  for (const group of groups) {
    const blocks = liveChildren(group);
    if (blocks.every((block) => made.has(block) && !keep.has(block))) {
      const contentName = (block: Y.Item) => {
        const content = contentOf(block);
        return content === undefined ? null : nodeName(content);
      };
      // 빈 줄로 남기기 좋은 것부터 고른다. 표만 넣었으면 빈 표가 남는다.
      const last =
        blocks.find((block) => contentName(block) === "paragraph") ??
        blocks.find((block) => contentName(block) !== "table") ??
        blocks[0];
      if (last) {
        keepBlock(last);
      }
    }
  }

  // 남기는 노드는 속성(블록 id, 제목 단계)도 남긴다.
  for (const item of made) {
    const parent = item.parent;
    if (
      item.parentSub !== null &&
      parent instanceof Y.AbstractType &&
      parent._item !== null &&
      keep.has(parent._item)
    ) {
      keep.add(item);
    }
  }
  return keep;
}

/**
 * 방금 한 단계(되돌리기 목록의 맨 위)를 되돌릴 때 남의 글이 있는 블록을 남긴다. 그 블록에서도 이 단계가 넣은 글자는 빠진다.
 * 다시 하기로 돌아온 단계도 같다. 되돌리기 목록은 편집기를 연 동안만 있어서 문서에 남는 것은 없다.
 */
export function protectLastStep(undo: Y.UndoManager): void {
  let step = undo.undoStack.at(-1) ?? null;
  let undone: StackItem | null = null;
  let keep: Set<Y.Item> | null = null;

  const mayDelete = undo.deleteFilter;
  undo.deleteFilter = (item) => {
    // Yjs는 단계를 목록에서 꺼낸 뒤 지울 항목마다 묻는다. 목록에 있으면 다른 단계를 되돌리는 중이다.
    // 되돌릴 것이 없어 조용히 버려진 단계가 남아 있을 수 있으니, 다시 하기에서는 거르지 않는다.
    if (undo.undoing && step !== null && !undo.undoStack.includes(step)) {
      // 첫 물음은 아무것도 지우기 전에 온다.
      keep ??= itemsToKeep(step, undo.doc);
      if (keep.has(item)) {
        return false;
      }
    }
    return mayDelete(item);
  };
  // 이 단계가 할 일이 없어서 알림 없이 버려졌으면 놓는다. 놓지 않으면 다음 단계까지 거른다.
  undo.on("stack-item-added", ({ type }) => {
    if (type === "undo" && step !== null && !undo.undoStack.includes(step)) {
      step = null;
      keep = null;
    }
  });
  undo.on("stack-item-popped", ({ stackItem, type }) => {
    if (type === "undo" && step !== null && !undo.undoStack.includes(step)) {
      undone = stackItem === step ? (undo.redoStack.at(-1) ?? null) : null;
      step = null;
      keep = null;
    } else if (type === "redo" && stackItem === undone) {
      step = undo.undoStack.at(-1) ?? null;
      undone = null;
    }
  });
}
