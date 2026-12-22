import type { BlockNoteEditor } from "@blocknote/core";
import { yUndoPluginKey } from "y-prosemirror";
import { protectLastStep } from "../collab/pageUndo";
import { pageIsBlank } from "../collab/pinPage";
import type { Category } from "../collab/pins";
import type { SavedTemplate } from "../collab/savedTemplates";
import type { pageSchema } from "./pageSchema";
import { templateBlocksToInsert, type PageBlockInput } from "./templateBlocks";
import type * as Y from "yjs";

// 빈 핀 페이지에 넣는 틀(결정 0055). 기본 블록(제목, 글, 체크리스트)만 쓴다.
// 여기 적힌 글만 넣는다. 카카오에서 찾은 이름, 주소, 전화는 넣지 않는다(결정 0007).
// 누가 어떤 틀을 골랐는지 남기지 않는다. 넣은 뒤에는 손으로 쓴 글과 같다.
// 핀 페이지를 저장한 틀(결정 0101)도 같은 단추 줄에 두고 같은 방법으로 넣는다.

export type PageEditor = BlockNoteEditor<
  typeof pageSchema.blockSchema,
  typeof pageSchema.inlineContentSchema,
  typeof pageSchema.styleSchema
>;

interface TemplateLine {
  type: "heading" | "paragraph" | "checkListItem";
  text: string;
}

export interface PageTemplate {
  id: "lodging" | "food" | "sight" | "transport";
  /** 단추의 글 */
  label: string;
  /** 이 카테고리의 핀이면 맨 앞에 보인다 */
  categories: readonly Category[];
  lines: readonly TemplateLine[];
}

const title = (text: string): TemplateLine => ({ type: "heading", text });
/** "예약번호: "처럼 뒤에 이어 쓰는 줄 */
const field = (name: string): TemplateLine => ({
  type: "paragraph",
  text: `${name}: `,
});
/** 빈 체크 칸. 무엇을 할지는 사람이 쓴다 */
const todo = (): TemplateLine => ({ type: "checkListItem", text: "" });

export const PAGE_TEMPLATES: readonly PageTemplate[] = [
  {
    id: "lodging",
    label: "숙소",
    categories: ["lodging"],
    lines: [
      title("예약 정보"),
      field("예약번호"),
      field("체크인"),
      field("체크아웃"),
      field("주차"),
      title("준비할 것"),
      todo(),
    ],
  },
  {
    id: "food",
    label: "맛집·카페",
    categories: ["food", "cafe"],
    lines: [
      title("먹을 것"),
      todo(),
      title("예약과 대기"),
      field("예약"),
      field("대기"),
    ],
  },
  {
    id: "sight",
    label: "관광·기타",
    categories: ["sight", "other"],
    lines: [title("볼 것"), todo(), field("입장료"), title("준비물"), todo()],
  },
  {
    id: "transport",
    label: "교통",
    categories: ["transport"],
    lines: [title("탈 것"), field("예약번호"), field("타는 곳"), field("시각")],
  },
];

/** 이 카테고리에 맞는 틀을 맨 앞에 둔다. 나머지 순서는 그대로다 */
export function templatesFor(category: Category): PageTemplate[] {
  const fits = (template: PageTemplate) =>
    template.categories.includes(category);
  return [
    ...PAGE_TEMPLATES.filter(fits),
    ...PAGE_TEMPLATES.filter((template) => !fits(template)),
  ];
}

/** 틀 단추 하나. 정해진 틀이거나 저장한 틀이다 */
export type TemplateChoice =
  | { kind: "fixed"; key: string; label: string; template: PageTemplate }
  | {
      kind: "saved";
      key: string;
      label: string;
      saved: SavedTemplate;
      blocks: PageBlockInput[];
    };

/**
 * 정해진 틀과 저장한 틀을 한 줄로 놓는다(결정 0101).
 * 카테고리에 맞는 정해진 틀, 맞는 저장한 틀, 나머지 정해진 틀, 나머지 저장한 틀 순서다.
 * 저장한 틀은 받은 순서(새것부터)를 지킨다. 걸러서 넣을 블록이 남지 않는 틀은 뺀다.
 */
export function templateChoices(
  category: Category,
  saved: readonly SavedTemplate[],
): TemplateChoice[] {
  const fixed = templatesFor(category).map((template): TemplateChoice => ({
    kind: "fixed",
    key: `fixed:${template.id}`,
    label: template.label,
    template,
  }));
  const mine = saved.flatMap((template): TemplateChoice[] => {
    const blocks = templateBlocksToInsert(template.blocks);
    return blocks.length === 0
      ? []
      : [
          {
            kind: "saved",
            key: `saved:${template.id}`,
            label: template.name,
            saved: template,
            blocks,
          },
        ];
  });
  const fixedFits = (choice: TemplateChoice) =>
    choice.kind === "fixed" && choice.template.categories.includes(category);
  const savedFits = (choice: TemplateChoice) =>
    choice.kind === "saved" && choice.saved.category === category;
  return [
    ...fixed.filter(fixedFits),
    ...mine.filter(savedFits),
    ...fixed.filter((choice) => !fixedFits(choice)),
    ...mine.filter((choice) => !savedFits(choice)),
  ];
}

/** 정해진 틀의 줄을 편집기에 넣을 블록으로 바꾼다 */
export function fixedTemplateBlocks(template: PageTemplate): PageBlockInput[] {
  return template.lines.map(({ type, text }) =>
    type === "heading"
      ? // 페이지 이름이 h2라서 그 아래 단계로 쓴다.
        { type, props: { level: 3 as const }, content: text }
      : { type, content: text },
  );
}

/** 편집기의 되돌리기. y-prosemirror가 편집기마다 하나 만든다 */
function undoManagerOf(editor: PageEditor): Y.UndoManager | undefined {
  const state = yUndoPluginKey.getState(editor.prosemirrorState) as
    { undoManager: Y.UndoManager } | undefined;
  return state?.undoManager;
}

/**
 * 빈 페이지에 틀을 넣는다. 그사이 글이 생겼으면 넣지 않고 false를 돌려준다.
 *
 * 있던 빈 줄은 바꾸거나 지우지 않고 그 위에 끼워 넣는다. 남이 같은 때 그 줄에 쓴 글이 지워진 줄에 들어가
 * 사라지지 않게 한다(결정 0028). 두 사람이 같은 때 다른 틀을 고르면 둘 다 들어간다.
 * 앞뒤의 타자와 묶이지 않게 되돌리기를 끊어서, 되돌리기 한 번에 틀만 모두 빠진다.
 * 그사이 남이 글을 쓴 블록은 되돌려도 남긴다. 틀은 여럿이 나눠 채우는 자리라서 그대로 지우면 남의 글이 사라진다.
 */
export function insertPageTemplate(
  editor: PageEditor,
  doc: Y.Doc,
  template: PageTemplate,
): boolean {
  return insertTemplateBlocks(editor, doc, fixedTemplateBlocks(template));
}

/** 고른 틀을 넣는다. 저장한 틀도 정해진 틀과 같이 넣고 같이 되돌린다(결정 0101) */
export function insertTemplateChoice(
  editor: PageEditor,
  doc: Y.Doc,
  choice: TemplateChoice,
): boolean {
  return choice.kind === "fixed"
    ? insertPageTemplate(editor, doc, choice.template)
    : insertTemplateBlocks(editor, doc, choice.blocks);
}

/** 블록을 빈 페이지에 틀로 넣는다. 규칙은 insertPageTemplate과 같다 */
export function insertTemplateBlocks(
  editor: PageEditor,
  doc: Y.Doc,
  blocks: readonly PageBlockInput[],
): boolean {
  const first = editor.document[0];
  if (!first || blocks.length === 0 || !pageIsBlank(doc)) {
    return false;
  }
  const undo = undoManagerOf(editor);
  undo?.stopCapturing();
  const inserted = editor.insertBlocks([...blocks], first, "before");
  if (undo) {
    undo.stopCapturing();
    protectLastStep(undo);
  }
  // 처음 채울 줄 끝에 글자 위치를 둔다. 제목 다음의 글 줄이다. 표와 구분선에는 두지 않는다.
  const start = inserted.find(
    (block) => block.type !== "heading" && Array.isArray(block.content),
  );
  if (start) {
    editor.setTextCursorPosition(start, "end");
  }
  return true;
}
