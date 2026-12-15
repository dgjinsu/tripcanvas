import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";

// 핀 페이지의 블록(F-06). BlockNote 기본 블록 중 글로 쓰는 것과 사진(#21, 결정 0034)을 둔다.
// 동영상·소리·파일 블록은 뺀다. 저장소에는 사진만 올린다.
// 블록을 빼면 빗금 메뉴와 붙여넣기에서도 빠진다.
const {
  paragraph,
  heading,
  quote,
  bulletListItem,
  numberedListItem,
  checkListItem,
  toggleListItem,
  codeBlock,
  table,
  divider,
  image,
} = defaultBlockSpecs;

export const pageSchema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph,
    heading,
    quote,
    bulletListItem,
    numberedListItem,
    checkListItem,
    toggleListItem,
    codeBlock,
    table,
    divider,
    image,
  },
});

/** 페이지에 쓸 수 있는 블록 종류 */
export const PAGE_BLOCK_TYPES = Object.keys(pageSchema.blockSpecs);
