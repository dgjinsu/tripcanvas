import { useCallback, useId, useSyncExternalStore } from "react";
import type * as Y from "yjs";
import { observePage, pageIsBlank } from "../collab/pinPage";
import type { Category } from "../collab/pins";
import {
  insertPageTemplate,
  templatesFor,
  type PageEditor,
} from "./pageTemplates";

/**
 * 빈 페이지 아래에 뜨는 틀 고르기(결정 0055). 글이 생기면 사라진다.
 * 편집기 아래에 둔다. 위에 두면 첫 글자를 쓰는 순간 쓰던 줄이 위로 튄다.
 */
export function PageTemplatePicker({
  editor,
  doc,
  category,
}: {
  editor: PageEditor;
  doc: Y.Doc;
  category: Category;
}) {
  const id = useId();
  const blank = useSyncExternalStore(
    useCallback((listener: () => void) => observePage(doc, listener), [doc]),
    () => pageIsBlank(doc),
  );
  if (!blank) {
    return null;
  }
  return (
    <div
      className="page-templates"
      role="group"
      aria-labelledby={`${id}-label`}
    >
      <p id={`${id}-label`} className="faint">
        틀을 골라 시작할 수 있어요.
      </p>
      <div className="page-template-list">
        {templatesFor(category).map((template) => (
          <button
            key={template.id}
            type="button"
            className="btn"
            onClick={() => {
              insertPageTemplate(editor, doc, template);
              // 누른 단추가 사라진다. 채울 줄로 초점을 옮긴다.
              editor.focus();
            }}
          >
            {template.label}
          </button>
        ))}
      </div>
    </div>
  );
}
