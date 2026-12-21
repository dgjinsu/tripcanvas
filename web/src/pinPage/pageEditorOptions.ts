import { ko } from "@blocknote/core/locales";
import { CollaborationExtension } from "@blocknote/core/yjs";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import { blockDataPhotos } from "./dataPhotos";
import { renderPageCursor } from "./pageCursor";
import { pageSchema } from "./pageSchema";

/** 사진 블록이 쓰는 올리기와 보기(결정 0034). 올리기가 없으면 사진 패널에 올리기 탭이 없다 */
export interface PageEditorFiles {
  uploadFile?: (file: File) => Promise<string>;
  resolveFileUrl: (url: string) => Promise<string>;
  /** 글에 통째로 박힌 사진(`data:` 주소)을 뺐다. 화면이 안내를 보여 준다 */
  onDataPhotoBlocked?: () => void;
}

export interface PageEditorUser {
  name: string;
  color: string;
}

/**
 * 핀 페이지 편집기 설정. 화면과 테스트가 같이 쓴다.
 * 되돌리기는 y-prosemirror의 UndoManager 하나만 맡는다. ProseMirror history를 끄지 않으면
 * 브라우저 메뉴의 실행 취소가 history로 가서 되돌리기가 두 갈래가 된다(docs/realtime.md의 '핀 페이지').
 * 씨앗은 따로 출처를 둬서 UndoManager에 담기지 않는다(결정 0028).
 * 사진은 `files`로 올리고 본다. 보기 권한이면 `uploadFile`을 넘기지 않는다(결정 0034).
 * 붙여 넣은 글에 박힌 `data:` 사진은 뺀다(`dataPhotos.ts`).
 */
export function pageEditorOptions(
  fragment: Y.XmlFragment,
  user: PageEditorUser,
  awareness: Awareness | null,
  files?: PageEditorFiles,
) {
  return {
    schema: pageSchema,
    ...(files?.uploadFile ? { uploadFile: files.uploadFile } : {}),
    ...(files ? { resolveFileUrl: files.resolveFileUrl } : {}),
    dictionary: ko,
    disableExtensions: ["history"],
    extensions: [
      CollaborationExtension({
        fragment,
        user: { name: user.name, color: user.color },
        ...(awareness ? { provider: { awareness } } : {}),
        renderCursor: renderPageCursor,
      }),
      blockDataPhotos(() => files?.onDataPhotoBlocked?.()),
    ],
  };
}

/** 커서 이름표를 바꾸는 확장의 모양. 참여자 목록이 늦게 와도 이름표를 고친다 */
export interface PageCursorExtension {
  updateUser: (user: PageEditorUser) => void;
}
