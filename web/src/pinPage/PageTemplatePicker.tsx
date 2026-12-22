import {
  useCallback,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type * as Y from "yjs";
import type { Participant } from "../api/endpoints";
import { observePage, pageIsBlank } from "../collab/pinPage";
import type { Category } from "../collab/pins";
import type { SavedTemplate } from "../collab/savedTemplates";
import { createSavedTemplatesStore, type Store } from "../tripMap/stores";
import {
  insertTemplateChoice,
  templateChoices,
  type PageEditor,
} from "./pageTemplates";
import { SaveTemplateDialog } from "./SaveTemplateDialog";

const NO_TEMPLATES: SavedTemplate[] = [];
const NO_STORE: Store<SavedTemplate[]> = {
  subscribe: () => () => undefined,
  getSnapshot: () => NO_TEMPLATES,
};

/**
 * 핀 페이지 아래의 틀 단추 줄(결정 0055, 0101). 편집 권한이고 서버와 맞춘 동안에만 그린다.
 * 빈 페이지면 정해진 틀과 저장한 틀을 한 줄로 보인다. 글이 생기면 고르기가 사라지고 `틀로 저장`이 보인다.
 * 편집기 아래에 둔다. 위에 두면 첫 글자를 쓰는 순간 쓰던 줄이 위로 튄다.
 * `tripDoc`이 없으면(테스트) 정해진 틀만 보이고 저장하지 않는다.
 */
export function PageTemplatePicker({
  editor,
  doc,
  category,
  tripDoc,
  me,
  participants,
}: {
  editor: PageEditor;
  doc: Y.Doc;
  category: Category;
  /** 저장한 틀이 있는 여행 문서 */
  tripDoc?: Y.Doc | null;
  /** 저장한 사람이다. 없으면 저장하지 않는다 */
  me?: Participant | null;
  /** 저장한 사람의 이름을 찾는다 */
  participants?: readonly Participant[];
}) {
  const id = useId();
  const blank = useSyncExternalStore(
    useCallback((listener: () => void) => observePage(doc, listener), [doc]),
    () => pageIsBlank(doc),
  );
  const store = useMemo(
    () => (tripDoc ? createSavedTemplatesStore(tripDoc) : NO_STORE),
    [tripDoc],
  );
  const saved = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const choices = useMemo(
    () => templateChoices(category, saved),
    [category, saved],
  );
  const [dialog, setDialog] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const canSave = Boolean(tripDoc && me);

  const dialogView = dialog && tripDoc && (
    <SaveTemplateDialog
      editor={editor}
      tripDoc={tripDoc}
      category={category}
      me={me ?? null}
      participants={participants ?? []}
      saved={saved}
      canSave={canSave && !blank}
      onSaved={(name) => {
        setDialog(false);
        setNotice(`‘${name}’ 틀을 저장했어요. 빈 페이지의 틀 단추에 나와요.`);
      }}
      onClose={() => setDialog(false)}
    />
  );

  // 대화상자는 같은 자리에 둔다. 연 사이 남이 글을 써서 단추 줄이 바뀌어도 닫히지 않는다.
  if (!blank) {
    if (!canSave) {
      return dialogView || null;
    }
    return (
      <>
        <div className="page-templates page-template-save">
          <button
            type="button"
            className="btn small"
            onClick={() => {
              setNotice(null);
              setDialog(true);
            }}
          >
            틀로 저장
          </button>
          {notice !== null && (
            <p className="faint" role="status">
              {notice}
            </p>
          )}
        </div>
        {dialogView}
      </>
    );
  }
  return (
    <>
      <div
        className="page-templates"
        role="group"
        aria-labelledby={`${id}-label`}
      >
        <p id={`${id}-label`} className="faint">
          틀을 골라 시작할 수 있어요.
        </p>
        <div className="page-template-list">
          {choices.map((choice) => (
            <button
              key={choice.key}
              type="button"
              className={choice.kind === "saved" ? "btn saved" : "btn"}
              title={choice.kind === "saved" ? "저장한 틀" : undefined}
              onClick={() => {
                insertTemplateChoice(editor, doc, choice);
                // 누른 단추가 사라진다. 채울 줄로 초점을 옮긴다.
                editor.focus();
              }}
            >
              {choice.kind === "saved" && <SavedMark />}
              {choice.label}
            </button>
          ))}
          {tripDoc && saved.length > 0 && (
            <button
              type="button"
              className="btn link page-template-manage"
              onClick={() => setDialog(true)}
            >
              틀 정리
            </button>
          )}
        </div>
      </div>
      {dialogView}
    </>
  );
}

/** 저장한 틀 단추의 표시. 글은 단추 이름에 있다 */
function SavedMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-6-4-6 4z" />
    </svg>
  );
}
