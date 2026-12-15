import { ko } from "@blocknote/core/locales";
import { CollaborationExtension } from "@blocknote/core/yjs";
import type { Awareness } from "y-protocols/awareness";
import type * as Y from "yjs";
import { renderPageCursor } from "./pageCursor";
import { pageSchema } from "./pageSchema";

export interface PageEditorUser {
  name: string;
  color: string;
}

/**
 * 핀 페이지 편집기 설정. 화면과 테스트가 같이 쓴다.
 * 되돌리기는 y-prosemirror의 UndoManager 하나만 맡는다. ProseMirror history를 끄지 않으면
 * 브라우저 메뉴의 실행 취소가 history로 가서 되돌리기가 두 갈래가 된다(docs/realtime.md의 '핀 페이지').
 * 씨앗은 따로 출처를 둬서 UndoManager에 담기지 않는다(결정 0028).
 */
export function pageEditorOptions(
  fragment: Y.XmlFragment,
  user: PageEditorUser,
  awareness: Awareness | null,
) {
  return {
    schema: pageSchema,
    dictionary: ko,
    disableExtensions: ["history"],
    extensions: [
      CollaborationExtension({
        fragment,
        user: { name: user.name, color: user.color },
        ...(awareness ? { provider: { awareness } } : {}),
        renderCursor: renderPageCursor,
      }),
    ],
  };
}

/** 커서 이름표를 바꾸는 확장의 모양. 참여자 목록이 늦게 와도 이름표를 고친다 */
export interface PageCursorExtension {
  updateUser: (user: PageEditorUser) => void;
}
