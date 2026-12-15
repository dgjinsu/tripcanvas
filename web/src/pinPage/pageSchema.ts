import { BlockNoteSchema, defaultBlockSpecs } from "@blocknote/core";

// 핀 페이지의 블록(F-06). BlockNote 기본 블록 중 글로 쓰는 것만 둔다.
// 사진·동영상·소리·파일 블록은 뺀다. 올리기는 #21(사진 올리기)에서 업로드 주소와 함께 정한다.
// 블록을 빼면 빗금 메뉴와 붙여넣기에서도 빠진다. 파일을 끌어 놓아도 올리지 않는다(uploadFile이 없다).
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
  },
});

/** 페이지에 쓸 수 있는 블록 종류 */
export const PAGE_BLOCK_TYPES = Object.keys(pageSchema.blockSpecs);
