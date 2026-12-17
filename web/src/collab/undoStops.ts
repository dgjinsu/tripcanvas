import * as Y from "yjs";

type StackItem = Y.UndoManager["undoStack"][number];

/**
 * 되돌릴 단계가 쓴 동선 항목이 앞의 자리로 돌아가게 한다(결정 0066). 되돌리기 직전에 부른다.
 *
 * 두 사람이 같은 항목을 동시에 옮기면 한 값만 보이지만 Yjs에는 둘 다 남는다. 보이는 쪽을 되돌리면
 * Yjs는 사이에 낀 남의 값을 남이 고친 것으로 보고 앞의 값을 되살리지 않는다. 내 값만 지워져 항목이 통째로 사라진다.
 * 동선 정리는 여러 항목을 한 번에 써서 한꺼번에 사라진다.
 * 그래서 내 값이 지금 보이는 값이면, 그 아래에 깔린 남의 값도 이 단계가 지우는 것으로 적는다.
 * 남이 나중에 쓴 값이 보이면 아무것도 하지 않는다. 그 값은 덮지 않는다.
 */
export function coverHiddenStops(step: StackItem, stops: Y.Map<unknown>): void {
  const store = stops.doc?.store;
  if (!store) {
    return;
  }
  const hidden = Y.createDeleteSet();
  for (const current of stops._map.values()) {
    if (current.deleted) {
      continue;
    }
    const under: Y.Item[] = [];
    let mine = false;
    let replaced = false;
    for (let item: Y.Item | null = current; item; item = item.left) {
      // 한 기기가 이어서 쓴 값은 Yjs가 한 항목으로 합친다. 바뀌기 직전의 값은 그 끝에 있다.
      const made = Y.isDeleted(step.insertions, item.lastId);
      if (made && (item === current || live(store, item) === current)) {
        mine = true;
      }
      // 이 단계가 바꾸기 전의 값이다. 여기까지가 그사이에 낀 값들이다.
      if (Y.isDeleted(step.deletions, item.lastId) && !made) {
        replaced = true;
        break;
      }
      if (!made) {
        under.push(item);
      }
    }
    if (!mine || !replaced) {
      continue;
    }
    for (const { id, length } of under) {
      const ranges = hidden.clients.get(id.client) ?? [];
      ranges.push({ clock: id.clock, len: length });
      hidden.clients.set(id.client, ranges);
    }
  }
  if (hidden.clients.size > 0) {
    step.insertions = Y.mergeDeleteSets([step.insertions, hidden]);
  }
}

/** 지웠다가 되돌려 살린 항목이면 살아난 항목 */
function live(store: Y.Doc["store"], item: Y.Item): Y.Item {
  let found = item;
  while (found.redone !== null) {
    found = Y.getItem(store, found.redone);
  }
  return found;
}
