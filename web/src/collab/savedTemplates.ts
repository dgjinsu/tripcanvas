import type * as Y from "yjs";
import { isCategory, type Category } from "./pins";
import { tripMaps } from "./tripDoc";

// 핀 페이지를 틀로 저장한 것(결정 0101, docs/realtime.md의 '저장한 틀').
// 키는 틀 id 하나이고 값은 `{ name, category, blocks, by, at }` 한 값이다. 틀마다 키가 달라서 동시에 저장해도 둘 다 남는다.
// 고치기는 없다. 같은 키에 다시 쓰면 남이 동시에 지운 틀이 되살아난다. 지우고 새로 저장한다.
// `blocks`는 BlockNote 블록 JSON이다. 이 파일은 모양을 모른다. 넣기 전에 pinPage/templateBlocks.ts가 거른다.

/** 이름은 앞뒤 공백을 지우고 이 길이까지다(UTF-16 길이). 입력칸의 maxLength와 같다 */
export const TEMPLATE_NAME_MAX = 30;
/** 틀 하나의 블록 수. 딸린 블록도 센다 */
export const TEMPLATE_BLOCKS_MAX = 200;
/** 틀 하나의 블록을 JSON으로 쓴 길이. 여행 문서는 모두가 여는 문서라 크게 두지 않는다 */
export const TEMPLATE_JSON_MAX = 20_000;
/** 여행 하나의 틀 수. 저마다 자기 문서를 보고 세므로 동시에 저장하면 조금 넘을 수 있다 */
export const TRIP_TEMPLATES_MAX = 30;

/** Date가 다룰 수 있는 가장 큰 시각 */
const MAX_TIME = 8.64e15;

/**
 * 틀을 쓰고 지우는 출처. 여행 문서의 되돌리기가 담는 출처가 아니다.
 * 틀은 핀 페이지에서 저장한다. 지도 화면의 되돌리기에 섞이면 모르는 사이에 틀이 사라지거나 되살아난다.
 */
export const SAVED_TEMPLATE_ORIGIN = Symbol("tripcanvas.savedTemplate");

export interface SavedTemplate {
  id: string;
  name: string;
  /** 저장한 핀의 카테고리. 틀린 값이면 null이고 어느 카테고리에도 맞지 않는다 */
  category: Category | null;
  /** BlockNote 블록 JSON. 비어 있지 않은 배열이다. 넣기 전에 거른다 */
  blocks: readonly unknown[];
  /** 저장한 참여자 id. 없거나 틀리면 null이다 */
  by: string | null;
  /** 저장한 시각(밀리초). 없거나 틀리면 null이고 맨 뒤에 둔다 */
  at: number | null;
}

/** 저장할 것. `blocks`는 JSON으로 쓸 수 있는 값이어야 한다 */
export interface TemplateDraft {
  name: string;
  category: Category;
  blocks: readonly unknown[];
}

/** `too-big`은 블록 수나 길이가 넘은 것, `full`은 상한에 닿은 여행, `empty`는 블록이 없는 것이다 */
export type SaveTemplateResult = "saved" | "full" | "too-big" | "empty";

/** 줄바꿈과 겹친 빈칸을 빈칸 하나로 바꾸고 앞뒤 공백을 지운 이름 */
export function cleanTemplateName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/** 블록 수. 딸린 블록(`children`)도 센다 */
export function countTemplateBlocks(blocks: readonly unknown[]): number {
  let count = 0;
  for (const block of blocks) {
    count += 1;
    if (typeof block === "object" && block !== null) {
      const children = (block as { children?: unknown }).children;
      if (Array.isArray(children)) {
        count += countTemplateBlocks(children);
      }
    }
  }
  return count;
}

/** 상한 안이면 문서에 쓸 JSON 글. 넘으면 null이다 */
function templateJson(blocks: readonly unknown[]): string | null {
  if (countTemplateBlocks(blocks) > TEMPLATE_BLOCKS_MAX) {
    return null;
  }
  const json = JSON.stringify(blocks);
  return json.length > TEMPLATE_JSON_MAX ? null : json;
}

/** 저장할 수 있는 크기인가. 대화상자가 저장 전에 알리는 데 쓴다 */
export function templateFits(blocks: readonly unknown[]): boolean {
  return templateJson(blocks) !== null;
}

function readTime(value: unknown): number | null {
  return typeof value === "number" && value >= 0 && value <= MAX_TIME
    ? value
    : null;
}

/**
 * 이름이 비었거나 블록이 없거나 상한을 넘으면 null이다. 카테고리, 저장한 사람, 시각은 틀린 칸만 null로 둔다.
 * 상한은 다른 기기(옛 판이나 고친 화면)가 쓴 값에도 본다. 넘는 틀은 넣지도, 세지도 않는다.
 */
function parseTemplate(id: string, value: unknown): SavedTemplate | null {
  if (id === "" || typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const name =
    typeof record.name === "string" ? cleanTemplateName(record.name) : "";
  if (name === "" || !Array.isArray(record.blocks)) {
    return null;
  }
  if (record.blocks.length === 0 || !templateFits(record.blocks)) {
    return null;
  }
  return {
    id,
    name,
    category: isCategory(record.category) ? record.category : null,
    blocks: record.blocks as unknown[],
    by: typeof record.by === "string" && record.by !== "" ? record.by : null,
    at: readTime(record.at),
  };
}

function compareTemplates(a: SavedTemplate, b: SavedTemplate): number {
  const at = a.at ?? Number.NEGATIVE_INFINITY;
  const bt = b.at ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) {
    return at > bt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 저장한 틀. 새것부터, 시각이 같으면 틀 id 순서다. 모양이 틀리거나 상한을 넘는 값은 뺀다. 지우지는 않는다 */
export function readSavedTemplates(doc: Y.Doc): SavedTemplate[] {
  const list: SavedTemplate[] = [];
  tripMaps(doc).pageTemplates.forEach((value, key) => {
    const template = parseTemplate(key, value);
    if (template) {
      list.push(template);
    }
  });
  return list.sort(compareTemplates);
}

/**
 * 틀을 저장한다. 되돌리기에 들어가지 않는다. 블록은 그대로 찍어 둔다. 저장한 뒤 페이지를 고쳐도 틀은 그대로다.
 * 이름이 비었거나 너무 길거나 참여자 id가 비면 던진다. 화면이 먼저 막는다.
 * 상한은 내 문서에서 읽을 수 있는 틀로 센다. 끊긴 채 여럿이 저장하면 조금 넘을 수 있다.
 * 읽지 못하는 값은 세지 않는다. 목록에 안 보여 지울 수 없는 값 때문에 가득 차지 않게 한다.
 */
export function saveTemplate(
  doc: Y.Doc,
  draft: TemplateDraft,
  ctx: { participantId: string; now?: () => number; newId?: () => string },
): SaveTemplateResult {
  const name = cleanTemplateName(draft.name);
  if (name === "" || name.length > TEMPLATE_NAME_MAX) {
    throw new RangeError(
      `name: 앞뒤 공백을 지우고 1~${TEMPLATE_NAME_MAX}자여야 한다`,
    );
  }
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  if (draft.blocks.length === 0) {
    return "empty";
  }
  const json = templateJson(draft.blocks);
  if (json === null) {
    return "too-big";
  }
  const { pageTemplates } = tripMaps(doc);
  if (readSavedTemplates(doc).length >= TRIP_TEMPLATES_MAX) {
    return "full";
  }
  const at = Math.min(ctx.now ? ctx.now() : Date.now(), MAX_TIME);
  const id = ctx.newId ? ctx.newId() : crypto.randomUUID();
  doc.transact(
    () =>
      pageTemplates.set(id, {
        name,
        category: draft.category,
        // JSON으로 한 번 바꿔 undefined 칸과 함수가 문서에 들어가지 않게 한다.
        blocks: JSON.parse(json) as unknown[],
        by: ctx.participantId,
        at,
      }),
    SAVED_TEMPLATE_ORIGIN,
  );
  return "saved";
}

/**
 * 틀을 지운다. 되돌리기에 들어가지 않는다. 남이 이미 지웠으면 false고 아무것도 쓰지 않는다.
 * 누가 지울 수 있는지는 화면이 canDeleteTemplate으로 먼저 본다. 문서는 남의 틀을 지우는 것을 막지 못한다.
 */
export function deleteSavedTemplate(doc: Y.Doc, id: string): boolean {
  const { pageTemplates } = tripMaps(doc);
  if (!pageTemplates.has(id)) {
    return false;
  }
  doc.transact(() => pageTemplates.delete(id), SAVED_TEMPLATE_ORIGIN);
  return true;
}

/** 내 틀은 내가, 남의 틀은 여행을 만든 사람만 지운다(결정 0101) */
export function canDeleteTemplate(
  template: SavedTemplate,
  meId: string,
  amOwner: boolean,
): boolean {
  return amOwner || (meId !== "" && template.by === meId);
}

/** 저장한 틀이 바뀌면 부른다. 끄는 함수를 돌려준다 */
export function observeSavedTemplates(
  doc: Y.Doc,
  listener: () => void,
): () => void {
  const { pageTemplates } = tripMaps(doc);
  pageTemplates.observe(listener);
  return () => pageTemplates.unobserve(listener);
}
