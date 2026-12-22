import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type * as Y from "yjs";
import { compareText, isOrderKey } from "./route";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 준비물 목록은 결정 0060과 0098을 따른다.
//
// - `packingItems`: 준비물 id → `{ text, order }` 한 값. 글을 고치면 통째로 바꾼다.
//   `order`는 넣을 때 지은 처음 자리다. 고치지 않는다. 아래 자리 값이 없을 때만 쓴다.
// - `packingAssignees`: 준비물 id → `"each"`나 참여자 id. "각자 챙기기"와 맡은 사람은 함께 있을 수 없어서 한 키다.
// - `packingChecks`: 함께 챙길 것은 준비물 id, 각자 챙길 것은 `{준비물 id}:{참여자 id}`가 키다.
// - `packingPositions`: 준비물 id → `{ group, order }` 한 값. 묶음 이름(없으면 null)과 묶음 안의 순서 키다(결정 0098).
//   옮기면 통째로 바꾼다. 값이 없거나 틀리면 묶음이 없고 처음 자리(`packingItems`의 `order`)에 둔다.
//   0098 전에 넣은 준비물과 예전 화면이 넣은 준비물이 그렇다.
// - `packingCounts`: 준비물 id → 개수(2~99). 없으면 1개다.
//
// 글, 자리, 개수, 맡은 사람을 다른 키에 둔다. 남이 글을 고치는 동안 내가 옮기거나 개수를 바꿔도 둘 다 남는다.
// 항목마다 맵을 두지 않는다. 지우는 동안 남이 고친 글이 지운 맵과 함께 사라지기 때문이다(결정 0060).
// 묶음은 따로 만들지 않는다. 준비물에 적힌 묶음 이름이 곧 묶음이다. 둘이 같은 이름을 쓰면 한 묶음이 된다.
// 함께와 각자를 바꿔도 체크를 지우지 않는다. 읽는 쪽이 지금 종류에 맞는 체크만 본다.
// 지운 항목의 맡은 사람, 체크, 자리, 개수가 남을 수 있다. `packingItems`에 없으면 읽지 않는다.

/** 준비물 글은 앞뒤 공백을 지우고 이 길이까지 받는다. 길이는 JS 문자열 길이로 센다 */
export const PACKING_TEXT_MAX = 100;

/** 이만큼 있으면 더 넣지 않는다. 동시에 넣어 넘은 것은 모두 읽는다 */
export const PACKING_ITEMS_MAX = 100;

/** 묶음 이름은 앞뒤 공백을 지우고 이 길이까지 받는다 */
export const PACKING_GROUP_MAX = 20;

/** 개수는 1부터 이만큼까지다 */
export const PACKING_COUNT_MAX = 99;

/** 맡은 사람 자리에 쓰는 "각자 챙기기". 참여자 id는 UUID라서 겹치지 않는다 */
export const EACH = "each";

export interface PackingItem {
  id: string;
  text: string;
  /** 묶음 이름. 없으면 null이다 */
  group: string | null;
  /** 개수. 1부터 `PACKING_COUNT_MAX`까지다. 각자 챙길 것이면 한 사람이 챙길 개수다 */
  count: number;
  /** `EACH`나 참여자 id. 없으면 null이다. 참여자가 아직 여행에 있는지는 보지 않는다 */
  assignee: string | null;
  /** 함께 챙길 것의 체크. 체크한 사람을 모르면(값이 틀리면) `by`가 null이다. 각자 챙길 것이면 늘 null이다 */
  packed: { by: string | null } | null;
  /** 각자 챙길 것을 챙긴 참여자 id. 함께 챙길 것이면 비어 있다 */
  packedBy: string[];
}

/** 넣을 준비물 하나 */
export interface PackingInput {
  text: string;
  each: boolean;
  /** 묶음 이름. 비었거나 없으면 묶음이 없다 */
  group?: string | null;
  /** 개수. 없으면 1개다 */
  count?: number;
}

/** 고칠 칸. 넘긴 칸만 쓴다 */
export interface PackingChanges {
  text?: string;
  /** 다른 묶음이면 그 묶음의 맨 뒤로 옮긴다. null이나 빈 글이면 묶음을 뺀다 */
  group?: string | null;
  count?: number;
}

/** 준비물을 넣는 함수가 받는 맥락이다. `newId`는 테스트에서 바꿔 끼운다 */
export interface PackingAddContext {
  origin: WriteOrigin;
  newId?: () => string;
}

interface ItemValue {
  text: string;
  /** 처음 자리의 순서 키. 틀리면 null이다 */
  order: string | null;
}

interface Position {
  group: string | null;
  /** 순서 키. 틀리면 null이고 묶음의 맨 뒤에 둔다 */
  order: string | null;
}

interface Entry {
  id: string;
  value: ItemValue;
  position: Position;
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

function readGroup(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const name = value.trim().normalize("NFC");
  return name === "" || name.length > PACKING_GROUP_MAX ? null : name;
}

/** 순서 키가 맞는 자리 값만 읽는다. 아니면 묶음 없이 처음 자리에 둔다. 묶음 이름만 틀리면 묶음 없음이다 */
function readPosition(raw: unknown, first: string | null): Position {
  return isRecord(raw) && isOrderKey(raw.order)
    ? { group: readGroup(raw.group), order: raw.order }
    : { group: null, order: first };
}

function readCount(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 2 &&
    value <= PACKING_COUNT_MAX
    ? value
    : 1;
}

function readAssignee(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** 한 준비물의 각자 체크 키는 모두 이 앞부분으로 시작한다 */
function checkKeyPrefix(itemId: string): string {
  return `${itemId}:`;
}

/** 글이 있는 준비물과 그 자리. 묶음, 순서 키, 준비물 id 순서다 */
function readEntries(doc: Y.Doc): Entry[] {
  const { packingItems, packingPositions } = tripMaps(doc);
  const entries: Entry[] = [];
  packingItems.forEach((raw, id) => {
    const value = readItemValue(raw);
    if (value !== null) {
      entries.push({
        id,
        value,
        position: readPosition(packingPositions.get(id), value.order),
      });
    }
  });
  return entries.sort(
    (a, b) =>
      compareGroups(a.position.group, b.position.group) ||
      compareOrder(a.position.order, b.position.order) ||
      compareText(a.id, b.id),
  );
}

/** 준비물 목록. 묶음(가나다, 묶음 없음은 맨 뒤), 순서 키, 준비물 id 순서다 */
export function readPacking(doc: Y.Doc): PackingItem[] {
  const { packingAssignees, packingChecks, packingCounts } = tripMaps(doc);
  const packedBy = new Map<string, string[]>();
  packingChecks.forEach((_value, key) => {
    const at = key.indexOf(":");
    if (at > 0 && at < key.length - 1) {
      const id = key.slice(0, at);
      packedBy.set(id, [...(packedBy.get(id) ?? []), key.slice(at + 1)]);
    }
  });
  return readEntries(doc).map(({ id, value, position }) => {
    const assignee = readAssignee(packingAssignees.get(id));
    const check = packingChecks.get(id);
    return {
      id,
      text: value.text,
      group: position.group,
      count: readCount(packingCounts.get(id)),
      assignee,
      packed:
        assignee !== EACH && check !== undefined
          ? { by: isRecord(check) ? readAssignee(check.by) : null }
          : null,
      packedBy:
        assignee === EACH ? (packedBy.get(id) ?? []).sort(compareText) : [],
    };
  });
}

/** 순서 키 비교. 틀린 키(null)는 맨 뒤다 */
export function compareOrder(a: string | null, b: string | null): number {
  if (a === null || b === null) {
    return a === b ? 0 : a === null ? 1 : -1;
  }
  return compareText(a, b);
}

/**
 * 묶음 비교. 가나다 순서이고 묶음 없음(null)은 맨 뒤다.
 * 화면에 보이는 순서일 뿐 문서에 쓰는 값은 이 순서에 기대지 않는다. 순서 키는 묶음마다 따로다.
 */
export function compareGroups(a: string | null, b: string | null): number {
  if (a === null || b === null) {
    return a === b ? 0 : a === null ? 1 : -1;
  }
  return a.localeCompare(b, "ko") || compareText(a, b);
}

function checkText(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed.length > PACKING_TEXT_MAX) {
    throw new RangeError(`text: 1~${PACKING_TEXT_MAX}자여야 한다`);
  }
  return trimmed;
}

/** 빈 글은 묶음이 없는 것이다 */
function checkGroup(group: string | null | undefined): string | null {
  if (group === null || group === undefined) {
    return null;
  }
  // 맥에서 복사한 글(NFD)도 같은 이름이면 한 묶음이다.
  const name = group.trim().normalize("NFC");
  if (name.length > PACKING_GROUP_MAX) {
    throw new RangeError(`group: ${PACKING_GROUP_MAX}자까지다`);
  }
  return name === "" ? null : name;
}

function checkCount(count: number): number {
  if (!Number.isInteger(count) || count < 1 || count > PACKING_COUNT_MAX) {
    throw new RangeError(`count: 1~${PACKING_COUNT_MAX}의 정수여야 한다`);
  }
  return count;
}

function checkPerson(name: string, value: string): void {
  if (value === "" || value.includes(":")) {
    throw new RangeError(`${name}: 비었거나 \`:\`가 있다`);
  }
}

/** 틀린 키(null)는 빼고 가장 뒤의 키. 없으면 null이다 */
function lastKey(keys: readonly (string | null)[]): string | null {
  let last: string | null = null;
  for (const key of keys) {
    if (key !== null && (last === null || key > last)) {
      last = key;
    }
  }
  return last;
}

/**
 * 준비물 여럿을 한 트랜잭션에서 넣고 넣은 id를 돌려준다. 저마다 그 묶음의 맨 뒤에 들어간다.
 * `PACKING_ITEMS_MAX`까지 남은 만큼만 앞에서부터 넣는다. 남은 자리가 없으면 아무것도 쓰지 않고 빈 배열이다.
 * 글, 묶음, 개수가 하나라도 틀리면 아무것도 쓰지 않고 던진다.
 */
export function addPackingItems(
  doc: Y.Doc,
  inputs: readonly PackingInput[],
  ctx: PackingAddContext,
): string[] {
  const checked = inputs.map((input) => ({
    text: checkText(input.text),
    group: checkGroup(input.group),
    count: checkCount(input.count ?? 1),
    each: input.each,
  }));
  const entries = readEntries(doc);
  const taken = checked.slice(
    0,
    Math.max(0, PACKING_ITEMS_MAX - entries.length),
  );
  if (taken.length === 0) {
    return [];
  }
  const newId = ctx.newId ?? (() => crypto.randomUUID());
  const ids = taken.map(() => {
    const id = newId();
    checkPerson("id", id);
    return id;
  });
  if (new Set(ids).size !== ids.length) {
    throw new RangeError("id: 겹친다");
  }
  // 처음 자리는 전체의 맨 뒤다. 예전 화면은 이 키로 줄을 세운다.
  let first = lastKey(entries.map((entry) => entry.value.order));
  const lastInGroup = new Map<string | null, string | null>();
  for (const { position } of entries) {
    lastInGroup.set(
      position.group,
      lastKey([lastInGroup.get(position.group) ?? null, position.order]),
    );
  }
  const { packingItems, packingAssignees, packingPositions, packingCounts } =
    tripMaps(doc);
  doc.transact(() => {
    taken.forEach((input, index) => {
      const id = ids[index]!;
      first = generateKeyBetween(first, null);
      const order = generateKeyBetween(
        lastInGroup.get(input.group) ?? null,
        null,
      );
      lastInGroup.set(input.group, order);
      packingItems.set(id, { text: input.text, order: first });
      packingPositions.set(id, { group: input.group, order });
      if (input.each) {
        packingAssignees.set(id, EACH);
      }
      if (input.count > 1) {
        packingCounts.set(id, input.count);
      }
    });
  }, ctx.origin);
  return ids;
}

/**
 * 준비물을 그 묶음의 맨 뒤에 넣고 id를 돌려준다. `each`면 각자 챙길 것이고, 아니면 맡은 사람이 없는 함께 챙길 것이다.
 * 이미 `PACKING_ITEMS_MAX`개면 쓰지 않고 null이다.
 */
export function addPackingItem(
  doc: Y.Doc,
  input: PackingInput,
  ctx: PackingAddContext,
): string | null {
  return addPackingItems(doc, [input], ctx)[0] ?? null;
}

/**
 * 글, 묶음, 개수를 한 트랜잭션에서 고친다. 넘긴 칸 가운데 지금 값과 다른 것만 쓴다.
 * 묶음을 바꾸면 새 묶음의 맨 뒤로 간다. 없는 준비물이면 false다.
 */
export function editPackingItem(
  doc: Y.Doc,
  id: string,
  changes: PackingChanges,
  origin: WriteOrigin,
): boolean {
  const text = changes.text === undefined ? undefined : checkText(changes.text);
  const group =
    changes.group === undefined ? undefined : checkGroup(changes.group);
  const count =
    changes.count === undefined ? undefined : checkCount(changes.count);
  const { packingItems, packingPositions, packingCounts } = tripMaps(doc);
  const value = readItemValue(packingItems.get(id));
  if (value === null) {
    return false;
  }
  const position = readPosition(packingPositions.get(id), value.order);
  const nextText = text !== undefined && text !== value.text ? text : null;
  const nextGroup =
    group !== undefined && group !== position.group ? { group } : null;
  const nextCount =
    count !== undefined && count !== readCount(packingCounts.get(id))
      ? count
      : null;
  if (nextText === null && nextGroup === null && nextCount === null) {
    return true;
  }
  const order =
    nextGroup === null
      ? null
      : generateKeyBetween(
          lastKey(
            readEntries(doc)
              .filter(
                (entry) =>
                  entry.id !== id && entry.position.group === nextGroup.group,
              )
              .map((entry) => entry.position.order),
          ),
          null,
        );
  doc.transact(() => {
    if (nextText !== null) {
      packingItems.set(id, {
        text: nextText,
        ...(value.order === null ? {} : { order: value.order }),
      });
    }
    if (nextGroup !== null) {
      packingPositions.set(id, { group: nextGroup.group, order });
    }
    if (nextCount === 1) {
      packingCounts.delete(id);
    } else if (nextCount !== null) {
      packingCounts.set(id, nextCount);
    }
  }, origin);
  return true;
}

/** 글을 고친다. 자리는 그대로 둔다. 같은 글이면 쓰지 않는다. 없는 준비물이면 false다 */
export function renamePackingItem(
  doc: Y.Doc,
  id: string,
  text: string,
  origin: WriteOrigin,
): boolean {
  return editPackingItem(doc, id, { text }, origin);
}

/**
 * 옮길 자리. `before` 뒤가 먼저고, `before`가 그 묶음에 없으면 `after` 앞이다.
 * 둘 다 없으면 `before`가 null일 때 맨 앞, 아니면 맨 뒤다. 화면이 본 이웃을 그사이 남이 옮기거나 지웠을 수 있다.
 */
function targetIndex(
  list: readonly { id: string }[],
  before: string | null,
  after: string | null,
): number {
  const ids = list.map((entry) => entry.id);
  const b = before === null ? -1 : ids.indexOf(before);
  if (b >= 0) {
    return b + 1;
  }
  const a = after === null ? -1 : ids.indexOf(after);
  if (a >= 0) {
    return a;
  }
  return before === null ? 0 : ids.length;
}

/**
 * 준비물을 `group` 묶음의 `before`와 `after` 사이로 옮긴다. 묶음 안에서 순서를 바꿀 때도, 다른 묶음으로 옮길 때도 쓴다.
 * `before`는 바로 앞에 올 준비물 id(맨 앞이면 null), `after`는 바로 뒤에 올 준비물 id(맨 뒤면 null)다.
 *
 * - 새 순서 키는 두 이웃의 키 사이에 짓는다. 다른 준비물은 건드리지 않는다.
 * - 이웃의 키가 같거나 틀려서 사이에 지을 수 없으면 그 이웃들의 키도 같은 트랜잭션에서 다시 짓는다(결정 0025와 같다).
 * - 자리가 그대로면 아무것도 쓰지 않는다. 없는 준비물이면 false다.
 */
export function movePackingItem(
  doc: Y.Doc,
  id: string,
  target: { group: string | null; before: string | null; after: string | null },
  origin: WriteOrigin,
): boolean {
  const group = checkGroup(target.group);
  const entries = readEntries(doc).filter(
    (entry) => entry.position.group === group || entry.id === id,
  );
  const self = entries.find((entry) => entry.id === id);
  if (self === undefined) {
    return false;
  }
  const list = entries.filter((entry) => entry.id !== id);
  const index = targetIndex(list, target.before, target.after);
  if (self.position.group === group) {
    const at = entries.indexOf(self);
    if (
      (entries[at - 1]?.id ?? null) === (list[index - 1]?.id ?? null) &&
      (entries[at + 1]?.id ?? null) === (list[index]?.id ?? null)
    ) {
      return true;
    }
  }

  // 키가 틀린 준비물은 묶음의 맨 뒤에 모여 있다. 그 사이나 뒤에 넣으면 앞쪽의 틀린 것부터 다시 짓는다.
  let start = index;
  while (start > 0 && list[start - 1]!.position.order === null) {
    start -= 1;
  }
  const lower = list[start - 1]?.position.order ?? null;
  // 앞 이웃과 키가 같거나 틀린 뒤쪽 준비물도 다시 짓는다. 키가 더 큰 첫 준비물이 위쪽 경계다.
  let end = index;
  while (end < list.length) {
    const order = list[end]!.position.order;
    if (order !== null && (lower === null || order > lower)) {
      break;
    }
    end += 1;
  }
  const upper = list[end]?.position.order ?? null;
  const ahead = list.slice(start, index);
  const behind = list.slice(index, end);
  const keys = generateNKeysBetween(
    lower,
    upper,
    ahead.length + 1 + behind.length,
  );
  const { packingPositions } = tripMaps(doc);
  doc.transact(() => {
    [...ahead, self, ...behind].forEach((entry, i) => {
      packingPositions.set(entry.id, { group, order: keys[i]! });
    });
  }, origin);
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
 * 준비물과 그 맡은 사람, 체크, 자리, 개수를 한 트랜잭션에서 지운다. 없는 준비물이면 아무것도 쓰지 않고 false다.
 * 지우는 동안 남이 글을 고쳤으면 그 글로 남는다. 나머지는 빠진다.
 */
export function deletePackingItem(
  doc: Y.Doc,
  id: string,
  origin: WriteOrigin,
): boolean {
  const {
    packingItems,
    packingAssignees,
    packingChecks,
    packingPositions,
    packingCounts,
  } = tripMaps(doc);
  if (readItemValue(packingItems.get(id)) === null) {
    return false;
  }
  const prefix = checkKeyPrefix(id);
  doc.transact(() => {
    packingItems.delete(id);
    packingAssignees.delete(id);
    packingPositions.delete(id);
    packingCounts.delete(id);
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
  const {
    packingItems,
    packingAssignees,
    packingChecks,
    packingPositions,
    packingCounts,
  } = tripMaps(doc);
  const maps = [
    packingItems,
    packingAssignees,
    packingChecks,
    packingPositions,
    packingCounts,
  ];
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
