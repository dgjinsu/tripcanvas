import * as Y from "yjs";
import { tripMaps } from "./tripDoc";

type StackItem = Y.UndoManager["undoStack"][number];
type Store = Y.Doc["store"];

/**
 * 되돌릴 단계를 Yjs에 넘기기 전에 고친다(결정 0069). 되돌리기와 다시 하기 직전에 부른다.
 *
 * 규칙은 값마다 하나다. **남이 쓴 값이 보이면 건드리지 않는다. 아니면 이 단계 앞의 값으로 간다.**
 * Yjs만으로는 두 가지가 어긋난다.
 *
 * - 두 사람이 같은 값을 동시에 고치면 하나만 보이지만 둘 다 남는다. 보이는 쪽을 되돌리면 Yjs는 사이에 낀
 *   남의 값을 나중에 고친 것으로 보고 앞의 값을 되살리지 않는다. 내 값만 지워져 칸이 빈다.
 *   그래서 사이에 낀 값도 이 단계가 지우는 것으로 적는다.
 * - 핀을 지웠다 되돌리면 핀 안의 남의 값도 이 기기가 베껴 되살린다. Yjs는 그것을 내 값으로 보고 덮는다.
 *   그래서 이 단계가 되살릴 것에서 앞의 값을 뺀다.
 *
 * 이 단계가 되살릴 핀을 남이 이미 다른 맵으로 되살렸으면(결정 0078) 단계 전체를 효과 없는 것으로 비운다.
 * 핀 맵만 건너뛰고 표, 동선, 숙소 밤을 따로 되살리면 남이 되살린 뒤 지운 값이 살아 있는 핀에 다시 붙는다.
 */
export function settleStep(step: StackItem, doc: Y.Doc): void {
  const { store } = doc;
  if (pinTakenOver(step, doc)) {
    step.deletions = Y.createDeleteSet();
    step.insertions = Y.createDeleteSet();
    return;
  }
  const covered = Y.createDeleteSet();
  const restored = Y.createDeleteSet();
  for (const [client, ranges] of step.deletions.clients) {
    for (const { clock, len } of ranges) {
      for (let at = clock; at < clock + len; at++) {
        const id = Y.createID(client, at);
        const over = valuesOver(step, store, id);
        if (over !== null) {
          add(restored, id);
          over.forEach((value) => add(covered, value));
        }
      }
    }
  }
  step.deletions = Y.mergeDeleteSets([restored]);
  if (covered.clients.size > 0) {
    step.insertions = Y.mergeDeleteSets([step.insertions, covered]);
  }
}

/**
 * 이 단계가 되살리거나 지울 핀 맵 자리에 이 단계와 상관없는 살아 있는 핀 맵이 있는지.
 * 되살릴 쪽(deletions)은 그 맵을 덮게 되고, 지울 쪽(insertions)은 이미 사라진 내 맵 대신 기록만 다시 쓰게 된다.
 */
function pinTakenOver(step: StackItem, doc: Y.Doc): boolean {
  const { pins } = tripMaps(doc);
  const takenOver = (item: Y.Item): boolean => {
    const shown =
      item.parentSub === null ? null : pins._map.get(item.parentSub);
    return (
      shown !== undefined &&
      shown !== null &&
      !shown.deleted &&
      live(doc.store, item) !== shown
    );
  };
  for (const [client, ranges] of step.insertions.clients) {
    for (const { clock, len } of ranges) {
      for (let at = clock; at < clock + len; at++) {
        const item: Y.Item | Y.GC = Y.getItem(
          doc.store,
          Y.createID(client, at),
        );
        if (
          item instanceof Y.Item &&
          item.parent === pins &&
          item.deleted &&
          takenOver(item)
        ) {
          return true;
        }
      }
    }
  }
  for (const [client, ranges] of step.deletions.clients) {
    for (const { clock, len } of ranges) {
      for (let at = clock; at < clock + len; at++) {
        const id = Y.createID(client, at);
        const item: Y.Item | Y.GC = Y.getItem(doc.store, id);
        if (
          !(item instanceof Y.Item) ||
          item.parent !== pins ||
          item.parentSub === null ||
          !isRemovedBy(step, id)
        ) {
          continue;
        }
        if (takenOver(item)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * `id`가 이 단계에서 바뀌거나 지워진 맵 값이면, 그 위에 쌓여 되살리기를 막는 값들.
 * 되살리면 안 되면 null이다. 맵 값이 아니면 Yjs에 그대로 맡긴다.
 */
function valuesOver(step: StackItem, store: Store, id: Y.ID): Y.ID[] | null {
  const value: Y.Item | Y.GC = Y.getItem(store, id);
  if (
    !(value instanceof Y.Item) ||
    value.parentSub === null ||
    !isRemovedBy(step, id)
  ) {
    return [];
  }
  const map = value.parent as Y.Map<unknown>;
  const maps = mapsOf(step, store, map);
  if (maps === null) {
    return null;
  }
  const shown = maps.at(-1)!._map.get(value.parentSub);
  let mine = false;
  const over = idsOf(value).filter(({ clock }) => clock > id.clock);
  for (let item = value.right; item; item = item.right) {
    over.push(...idsOf(item));
    mine ||= isMadeBy(step, item.lastId) && live(store, item) === shown;
  }
  if (shown && !shown.deleted && !mine) {
    return null;
  }
  // 핀을 지웠다 되살린 뒤에 쌓인 값은 새 맵에 있다.
  for (const later of maps.slice(1)) {
    let item = later._map.get(value.parentSub) ?? null;
    for (; item; item = item.left) {
      over.push(...idsOf(item));
    }
  }
  return over.filter((other) => !isRemovedBy(step, other));
}

/**
 * 핀을 지웠다 되살릴 때마다 새 맵이 생긴다. `map`부터 지금 보이는 맵까지 차례로 준다.
 * 사라졌고 이 단계가 되살리지도 않으면 null이다.
 */
function mapsOf(
  step: StackItem,
  store: Store,
  map: Y.Map<unknown>,
): Y.Map<unknown>[] | null {
  const maps = [map];
  let holder: Y.Item | Y.GC | null = map._item;
  if (holder === null || isRemovedBy(step, holder.id)) {
    return maps;
  }
  while (holder instanceof Y.Item && holder.redone !== null) {
    holder = Y.getItem(store, holder.redone);
    if (holder instanceof Y.Item && holder.content instanceof Y.ContentType) {
      maps.push(holder.content.type as Y.Map<unknown>);
    }
  }
  return holder instanceof Y.Item && !holder.deleted ? maps : null;
}

/** 한 항목에 든 값들. 한 기기가 이어서 쓴 값은 Yjs가 한 항목으로 합친다 */
function idsOf({ id, length }: Y.Item): Y.ID[] {
  return Array.from({ length }, (_, i) => Y.createID(id.client, id.clock + i));
}

function isMadeBy(step: StackItem, id: Y.ID): boolean {
  return Y.isDeleted(step.insertions, id);
}

function isRemovedBy(step: StackItem, id: Y.ID): boolean {
  return Y.isDeleted(step.deletions, id) && !isMadeBy(step, id);
}

/** 지웠다가 되살린 항목이면 살아난 항목. 그 뒤에 남이 핀째 지웠으면 내용이 치워진 GC일 수 있다 */
function live(store: Store, item: Y.Item): Y.Item | Y.GC {
  let found: Y.Item | Y.GC = item;
  while (found instanceof Y.Item && found.redone !== null) {
    found = Y.getItem(store, found.redone);
  }
  return found;
}

function add(
  set: ReturnType<typeof Y.createDeleteSet>,
  { client, clock }: Y.ID,
): void {
  const ranges = set.clients.get(client) ?? [];
  ranges.push({ clock, len: 1 });
  set.clients.set(client, ranges);
}
