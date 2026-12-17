import { generateKeyBetween } from "fractional-indexing";
import type * as Y from "yjs";
import { compareText, isOrderKey } from "./route";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 준비물 목록은 결정 0060을 따른다.
//
// - `packingItems`: 준비물 id → `{ text, order }` 한 값. 글을 고치면 통째로 바꾼다. 순서는 바꾸지 않는다.
// - `packingAssignees`: 준비물 id → `"each"`나 참여자 id. "각자 챙기기"와 맡은 사람은 함께 있을 수 없어서 한 키다.
// - `packingChecks`: 함께 챙길 것은 준비물 id, 각자 챙길 것은 `{준비물 id}:{참여자 id}`가 키다.
//
// 항목마다 맵을 두지 않는다. 지운 항목을 되돌릴 때 그사이 남이 고친 글이 빈 채로 돌아오기 때문이다(결정 0017).
// 함께와 각자를 바꿔도 체크를 지우지 않는다. 읽는 쪽이 지금 종류에 맞는 체크만 본다.
// 지운 항목의 맡은 사람과 체크가 남을 수 있다. `packingItems`에 없으면 읽지 않는다.

/** 준비물 글은 앞뒤 공백을 지우고 이 길이까지 받는다. 길이는 JS 문자열 길이로 센다 */
export const PACKING_TEXT_MAX = 100;

/** 이만큼 있으면 더 넣지 않는다. 동시에 넣어 넘은 것은 모두 읽는다 */
export const PACKING_ITEMS_MAX = 100;

/** 맡은 사람 자리에 쓰는 "각자 챙기기". 참여자 id는 UUID라서 겹치지 않는다 */
export const EACH = "each";

export interface PackingItem {
  id: string;
  text: string;
  /** `EACH`나 참여자 id. 없으면 null이다. 참여자가 아직 여행에 있는지는 보지 않는다 */
  assignee: string | null;
  /** 함께 챙길 것의 체크. 체크한 사람을 모르면(값이 틀리면) `by`가 null이다. 각자 챙길 것이면 늘 null이다 */
  packed: { by: string | null } | null;
  /** 각자 챙길 것을 챙긴 참여자 id. 함께 챙길 것이면 비어 있다 */
  packedBy: string[];
}

/** 준비물을 넣는 함수가 받는 맥락이다. `newId`는 테스트에서 바꿔 끼운다 */
export interface PackingAddContext {
  origin: WriteOrigin;
  newId?: () => string;
}

interface ItemValue {
  text: string;
  /** 순서 키. 틀리면 null이고 맨 뒤에 둔다 */
  order: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 글이 없는 값은 항목이 아니다. 글과 순서를 한 값으로 써서 동시 편집으로는 생기지 않는다 */
function readItemValue(value: unknown): ItemValue | null {
  if (!isRecord(value) || typeof value.text !== "string") {
    return null;
  }
  const text = value.text.trim();
  return text === ""
    ? null
    : { text, order: isOrderKey(value.order) ? value.order : null };
}

function readAssignee(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** 한 준비물의 각자 체크 키는 모두 이 앞부분으로 시작한다 */
function checkKeyPrefix(itemId: string): string {
  return `${itemId}:`;
}

/** 준비물 목록. 순서 키, 준비물 id 순서다 */
export function readPacking(doc: Y.Doc): PackingItem[] {
  const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
  const packedBy = new Map<string, string[]>();
  packingChecks.forEach((_value, key) => {
    const at = key.indexOf(":");
    if (at > 0 && at < key.length - 1) {
      const id = key.slice(0, at);
      packedBy.set(id, [...(packedBy.get(id) ?? []), key.slice(at + 1)]);
    }
  });
  const items: { item: PackingItem; order: string | null }[] = [];
  packingItems.forEach((raw, id) => {
    const value = readItemValue(raw);
    if (value === null) {
      return;
    }
    const assignee = readAssignee(packingAssignees.get(id));
    const check = packingChecks.get(id);
    items.push({
      order: value.order,
      item: {
        id,
        text: value.text,
        assignee,
        packed:
          assignee !== EACH && check !== undefined
            ? { by: isRecord(check) ? readAssignee(check.by) : null }
            : null,
        packedBy:
          assignee === EACH ? (packedBy.get(id) ?? []).sort(compareText) : [],
      },
    });
  });
  return items
    .sort(
      (a, b) =>
        compareOrder(a.order, b.order) || compareText(a.item.id, b.item.id),
    )
    .map(({ item }) => item);
}

/** 순서 키 비교. 틀린 키(null)는 맨 뒤다 */
export function compareOrder(a: string | null, b: string | null): number {
  if (a === null || b === null) {
    return a === b ? 0 : a === null ? 1 : -1;
  }
  return compareText(a, b);
}

function checkText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > PACKING_TEXT_MAX) {
    throw new RangeError(`text: 1~${PACKING_TEXT_MAX}자여야 한다`);
  }
  return trimmed;
}

function checkPerson(name: string, value: string): void {
  if (value === "" || value.includes(":")) {
    throw new RangeError(`${name}: 비었거나 \`:\`가 있다`);
  }
}

/**
 * 준비물을 맨 뒤에 넣고 id를 돌려준다. `each`면 각자 챙길 것이고, 아니면 맡은 사람이 없는 함께 챙길 것이다.
 * 이미 `PACKING_ITEMS_MAX`개면 쓰지 않고 null이다.
 */
export function addPackingItem(
  doc: Y.Doc,
  input: { text: string; each: boolean },
  ctx: PackingAddContext,
): string | null {
  const text = checkText(input.text);
  const { packingItems, packingAssignees } = tripMaps(doc);
  let count = 0;
  let last: string | null = null;
  packingItems.forEach((raw) => {
    const value = readItemValue(raw);
    if (value === null) {
      return;
    }
    count += 1;
    if (value.order !== null && (last === null || value.order > last)) {
      last = value.order;
    }
  });
  if (count >= PACKING_ITEMS_MAX) {
    return null;
  }
  const id = (ctx.newId ?? (() => crypto.randomUUID()))();
  checkPerson("id", id);
  const order = generateKeyBetween(last, null);
  doc.transact(() => {
    packingItems.set(id, { text, order });
    if (input.each) {
      packingAssignees.set(id, EACH);
    }
  }, ctx.origin);
  return id;
}

/** 글을 고친다. 순서는 그대로 둔다. 같은 글이면 쓰지 않는다. 없는 준비물이면 false다 */
export function renamePackingItem(
  doc: Y.Doc,
  id: string,
  text: string,
  origin: WriteOrigin,
): boolean {
  const next = checkText(text);
  const { packingItems } = tripMaps(doc);
  const raw = packingItems.get(id);
  const value = readItemValue(raw);
  if (value === null) {
    return false;
  }
  if (value.text !== next) {
    doc.transact(() => {
      packingItems.set(id, {
        text: next,
        ...(value.order === null ? {} : { order: value.order }),
      });
    }, origin);
  }
  return true;
}

/** 맡은 사람을 정한다. `EACH`면 각자 챙길 것이 되고, null이면 맡은 사람을 비운다. 없는 준비물이면 false다 */
export function setPackingAssignee(
  doc: Y.Doc,
  id: string,
  assignee: string | null,
  origin: WriteOrigin,
): boolean {
  if (assignee !== null) {
    checkPerson("assignee", assignee);
  }
  const { packingItems, packingAssignees } = tripMaps(doc);
  if (readItemValue(packingItems.get(id)) === null) {
    return false;
  }
  if (readAssignee(packingAssignees.get(id)) !== assignee) {
    doc.transact(() => {
      if (assignee === null) {
        packingAssignees.delete(id);
      } else {
        packingAssignees.set(id, assignee);
      }
    }, origin);
  }
  return true;
}

/**
 * 챙겼다고 표시하거나 취소한다. 각자 챙길 것이면 이 참여자의 체크만 바꾼다.
 * 함께 챙길 것이면 누가 체크했든 하나를 바꾼다. 이미 그 상태면 쓰지 않는다. 없는 준비물이면 false다.
 */
export function setPacked(
  doc: Y.Doc,
  id: string,
  on: boolean,
  ctx: { participantId: string; origin: WriteOrigin; now?: () => number },
): boolean {
  checkPerson("participantId", ctx.participantId);
  const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
  if (readItemValue(packingItems.get(id)) === null) {
    return false;
  }
  const each = readAssignee(packingAssignees.get(id)) === EACH;
  const key = each ? `${checkKeyPrefix(id)}${ctx.participantId}` : id;
  if (packingChecks.has(key) !== on) {
    doc.transact(() => {
      if (on) {
        const at = (ctx.now ?? Date.now)();
        packingChecks.set(key, each ? at : { by: ctx.participantId, at });
      } else {
        packingChecks.delete(key);
      }
    }, ctx.origin);
  }
  return true;
}

/**
 * 준비물과 그 맡은 사람, 체크를 한 트랜잭션에서 지운다. 없는 준비물이면 아무것도 쓰지 않고 false다.
 * 지우는 동안 남이 글을 고쳤으면 그 글로 남는다. 맡은 사람과 체크는 빠진다.
 */
export function deletePackingItem(
  doc: Y.Doc,
  id: string,
  origin: WriteOrigin,
): boolean {
  const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
  if (readItemValue(packingItems.get(id)) === null) {
    return false;
  }
  const prefix = checkKeyPrefix(id);
  doc.transact(() => {
    packingItems.delete(id);
    packingAssignees.delete(id);
    for (const key of [...packingChecks.keys()]) {
      if (key === id || key.startsWith(prefix)) {
        packingChecks.delete(key);
      }
    }
  }, origin);
  return true;
}

/** 준비물이 바뀌면 부른다. 한 트랜잭션에서 여러 맵이 바뀌어도 맵마다 부른다. 끄는 함수를 돌려준다 */
export function observePacking(doc: Y.Doc, listener: () => void): () => void {
  const { packingItems, packingAssignees, packingChecks } = tripMaps(doc);
  const maps = [packingItems, packingAssignees, packingChecks];
  const handler = () => listener();
  for (const map of maps) {
    map.observe(handler);
  }
  return () => {
    for (const map of maps) {
      map.unobserve(handler);
    }
  };
}

/**
 * 이 기기에서 여행 문서를 바꾸면 부른다. 되돌리기와 다시 하기도 센다. 남의 변경에는 부르지 않는다.
 * 방금 한 동작을 되돌리는 단추를 치울 때 쓴다. 끄는 함수를 돌려준다.
 */
export function observeLocalChanges(
  doc: Y.Doc,
  listener: () => void,
): () => void {
  const handler = (transaction: Y.Transaction) => {
    if (transaction.local && transaction.changed.size > 0) {
      listener();
    }
  };
  doc.on("afterTransaction", handler);
  return () => doc.off("afterTransaction", handler);
}
