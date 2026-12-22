import type { Block, PartialBlock } from "@blocknote/core";
import { TEMPLATE_BLOCKS_MAX } from "../collab/savedTemplates";
import { pageSchema } from "./pageSchema";

// 핀 페이지를 틀로 저장할 때와 저장한 틀을 넣을 때 블록을 바꾸고 거른다(결정 0101).
// 저장: 블록 id와 기본값 속성을 빼고, 사진을 빼고, 체크를 풀고, 맨 끝의 빈 줄을 뺀다.
// 넣기: 여행 문서의 틀은 다른 기기가 쓴 값이다. 페이지 스키마에 맞는 것만 남긴다. 맞지 않는 값은 편집기가 던지거나 그 줄을 지운다.

type Schema = typeof pageSchema;
export type PageBlock = Block<
  Schema["blockSchema"],
  Schema["inlineContentSchema"],
  Schema["styleSchema"]
>;
export type PageBlockInput = PartialBlock<
  Schema["blockSchema"],
  Schema["inlineContentSchema"],
  Schema["styleSchema"]
>;

/** 틀에 넣지 않는 블록. 사진은 그 장소의 내용이고, 사진 주소에 여행 id가 들어 있다 */
const LEFT_OUT: ReadonlySet<string> = new Set(["image"]);
/** 딸린 블록은 이 깊이까지만 넣는다. 편집기에서 만들 수 있는 것보다 넉넉하다 */
const MAX_DEPTH = 12;
/** 링크로 남기는 주소. 나머지는 글만 남긴다 */
const LINK_SCHEMES = ["http:", "https:", "mailto:", "tel:"];

type Json = Record<string, unknown>;

interface PropSpec {
  default?: unknown;
  values?: readonly unknown[];
  type?: string;
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function specOf(type: string): {
  content: string;
  props: Record<string, PropSpec>;
} | null {
  if (LEFT_OUT.has(type) || !Object.hasOwn(pageSchema.blockSpecs, type)) {
    return null;
  }
  const spec = pageSchema.blockSpecs[type as keyof Schema["blockSpecs"]];
  return {
    content: spec.config.content,
    props: spec.config.propSchema,
  };
}

/** 속성 값이 스키마에 맞는가 */
function propFits(spec: PropSpec, value: unknown): boolean {
  if (spec.values) {
    return spec.values.includes(value);
  }
  const kind = spec.type ?? typeof spec.default;
  if (kind === "number") {
    return typeof value === "number" && Number.isFinite(value);
  }
  return typeof value === kind;
}

/** 스키마에 있고 값이 맞는 속성. `dropDefaults`면 기본값과 같은 것도 뺀다 */
function cleanProps(
  specs: Record<string, PropSpec>,
  props: unknown,
  dropDefaults: boolean,
): Json {
  const out: Json = {};
  if (!isRecord(props)) {
    return out;
  }
  for (const [key, spec] of Object.entries(specs)) {
    const value = props[key];
    if (value === undefined || !propFits(spec, value)) {
      continue;
    }
    if (dropDefaults && value === spec.default) {
      continue;
    }
    out[key] = value;
  }
  return out;
}

const STYLE_SPECS = pageSchema.styleSchema as Record<
  string,
  { propSchema: "boolean" | "string" }
>;

function cleanStyles(styles: unknown): Json {
  const out: Json = {};
  if (!isRecord(styles)) {
    return out;
  }
  for (const [key, spec] of Object.entries(STYLE_SPECS)) {
    const value = styles[key];
    if (
      spec.propSchema === "boolean"
        ? value === true
        : typeof value === "string" && value !== ""
    ) {
      out[key] = value;
    }
  }
  return out;
}

function linkAllowed(href: string): boolean {
  try {
    return LINK_SCHEMES.includes(new URL(href).protocol);
  } catch {
    return false;
  }
}

/** 글 조각. 빈 글은 버린다. `plain`이면 글 모양을 뺀다 */
function cleanText(item: unknown, plain: boolean): Json | null {
  if (typeof item === "string") {
    return item === "" ? null : { type: "text", text: item, styles: {} };
  }
  if (!isRecord(item) || item.type !== "text") {
    return null;
  }
  if (typeof item.text !== "string" || item.text === "") {
    return null;
  }
  return {
    type: "text",
    text: item.text,
    styles: plain ? {} : cleanStyles(item.styles),
  };
}

/** 한 줄의 글. 링크는 허락한 주소만 링크로 두고, 나머지는 안의 글만 남긴다 */
function cleanInline(content: unknown, plain: boolean): Json[] {
  if (typeof content === "string") {
    const text = cleanText(content, plain);
    return text ? [text] : [];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const out: Json[] = [];
  for (const item of content) {
    if (isRecord(item) && item.type === "link") {
      const inner = (
        Array.isArray(item.content) ? item.content : [item.content]
      )
        .map((text) => cleanText(text, plain))
        .filter((text): text is Json => text !== null);
      if (inner.length === 0) {
        continue;
      }
      if (!plain && typeof item.href === "string" && linkAllowed(item.href)) {
        out.push({ type: "link", href: item.href, content: inner });
      } else {
        out.push(...inner);
      }
      continue;
    }
    const text = cleanText(item, plain);
    if (text) {
      out.push(text);
    }
  }
  return out;
}

const CELL_PROPS: Record<string, PropSpec> = {
  backgroundColor: { default: "default" },
  textColor: { default: "default" },
  textAlignment: {
    default: "left",
    values: ["left", "center", "right", "justify"],
  },
  colspan: { default: 1 },
  rowspan: { default: 1 },
};

/**
 * 표 칸. 합친 칸 수는 표의 칸 수(`colspan`)와 줄 수(`rowspan`)까지다.
 * 넘는 값을 두면 2만 칸짜리 `<col>`처럼 페이지를 여는 화면마다 무거워진다.
 */
function cleanCell(
  cell: unknown,
  dropDefaults: boolean,
  span: { colspan: number; rowspan: number },
): Json {
  if (isRecord(cell) && cell.type === "tableCell") {
    const props = cleanProps(CELL_PROPS, cell.props, dropDefaults);
    for (const key of ["colspan", "rowspan"] as const) {
      const value = props[key];
      if (
        typeof value === "number" &&
        (!Number.isInteger(value) || value < 1 || value > span[key])
      ) {
        delete props[key];
      }
    }
    return {
      type: "tableCell",
      ...(Object.keys(props).length > 0 || !dropDefaults ? { props } : {}),
      content: cleanInline(cell.content, false),
    };
  }
  // 칸이 글 조각 배열이면 칸 속성 없이 그 글을 쓴다.
  return { type: "tableCell", content: cleanInline(cell, false) };
}

/** 표 내용. 줄과 칸이 없으면 null이다 */
function cleanTable(content: unknown, dropDefaults: boolean): Json | null {
  if (!isRecord(content) || !Array.isArray(content.rows)) {
    return null;
  }
  const rawRows = content.rows.filter(
    (row): row is Record<string, unknown> & { cells: unknown[] } =>
      isRecord(row) && Array.isArray(row.cells) && row.cells.length > 0,
  );
  const span = {
    colspan: Math.max(0, ...rawRows.map((row) => row.cells.length)),
    rowspan: rawRows.length,
  };
  const rows = rawRows.map((row) => ({
    cells: row.cells.map((cell) => cleanCell(cell, dropDefaults, span)),
  }));
  if (rows.length === 0) {
    return null;
  }
  const table: Json = { type: "tableContent", rows };
  if (Array.isArray(content.columnWidths)) {
    // 저장한 JSON에서는 정하지 않은 폭(undefined)이 null이 된다.
    table.columnWidths = content.columnWidths.map((width) =>
      typeof width === "number" && Number.isFinite(width) && width > 0
        ? width
        : undefined,
    );
  }
  for (const key of ["headerRows", "headerCols"]) {
    const value = content[key];
    if (typeof value === "number" && Number.isInteger(value) && value > 0) {
      table[key] = value;
    }
  }
  return table;
}

interface CleanOptions {
  /** 기본값과 같은 속성과 빈 칸을 뺀다. 저장할 때 쓴다 */
  compact: boolean;
  /** 남은 블록 수. 다 쓰면 더 넣지 않는다 */
  budget: { left: number };
}

/** 블록 하나를 거른다. 넣지 않는 블록이면 딸린 블록을 대신 돌려준다 */
function cleanBlock(
  block: unknown,
  depth: number,
  options: CleanOptions,
): Json[] {
  if (!isRecord(block) || typeof block.type !== "string") {
    return [];
  }
  const childrenOf = () =>
    depth < MAX_DEPTH && Array.isArray(block.children)
      ? cleanBlocks(block.children, depth + 1, options)
      : [];
  const spec = specOf(block.type);
  if (spec === null) {
    // 사진처럼 넣지 않는 블록에 딸린 블록은 한 단계 올린다.
    return block.type === "image" ? childrenOf() : [];
  }
  if (options.budget.left <= 0) {
    return [];
  }
  // 딸린 블록보다 먼저 센다. 상한에 닿으면 앞에서부터 남는다.
  options.budget.left -= 1;
  const children = childrenOf();
  const out: Json = { type: block.type };
  const props = cleanProps(spec.props, block.props, options.compact);
  if (block.type === "checkListItem") {
    // 틀은 새로 채울 자리다. 다 챙긴 체크가 다른 장소에 따라가지 않게 푼다.
    delete props.checked;
  }
  if (Object.keys(props).length > 0 || !options.compact) {
    out.props = props;
  }
  if (spec.content === "inline" || spec.content === "plain") {
    const content = cleanInline(block.content, spec.content === "plain");
    if (content.length > 0 || !options.compact) {
      out.content = content;
    }
  } else if (spec.content === "table") {
    const table = cleanTable(block.content, options.compact);
    if (table === null) {
      // 줄이 없는 표는 버리고 딸린 블록만 올린다.
      options.budget.left += 1;
      return children;
    }
    out.content = table;
  }
  if (children.length > 0 || !options.compact) {
    out.children = children;
  }
  return [out];
}

function cleanBlocks(
  blocks: readonly unknown[],
  depth: number,
  options: CleanOptions,
): Json[] {
  return blocks.flatMap((block) => cleanBlock(block, depth, options));
}

/** 글도 딸린 블록도 없는 단락 */
function isBlankLine(block: Json): boolean {
  return (
    block.type === "paragraph" &&
    (!Array.isArray(block.content) || block.content.length === 0) &&
    (!Array.isArray(block.children) || block.children.length === 0)
  );
}

/**
 * 지금 페이지를 틀로 저장할 블록으로 바꾼다. JSON으로 그대로 쓸 수 있다.
 * 사진은 빼고 딸린 블록은 한 단계 올린다. 체크는 모두 푼다. 맨 끝의 빈 줄은 뺀다.
 * 블록 수는 거르지 않는다. 상한은 저장할 때 본다.
 */
export function templateFromPage(document: readonly PageBlock[]): Json[] {
  const blocks = cleanBlocks(document, 0, {
    compact: true,
    budget: { left: Number.POSITIVE_INFINITY },
  });
  while (blocks.length > 0 && isBlankLine(blocks[blocks.length - 1] as Json)) {
    blocks.pop();
  }
  return blocks;
}

/**
 * 저장한 틀의 블록을 편집기에 넣을 모양으로 거른다. 스키마에 없는 블록, 속성, 글 모양과 사진은 버린다.
 * 블록은 TEMPLATE_BLOCKS_MAX개까지다. 남는 것이 없으면 빈 배열이다.
 */
export function templateBlocksToInsert(
  blocks: readonly unknown[],
): PageBlockInput[] {
  return cleanBlocks(blocks, 0, {
    compact: false,
    budget: { left: TEMPLATE_BLOCKS_MAX },
  });
}
