import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type * as Y from "yjs";
import type { Participant } from "../api/endpoints";
import type { Category } from "../collab/pins";
import {
  canDeleteTemplate,
  cleanTemplateName,
  deleteSavedTemplate,
  saveTemplate,
  TEMPLATE_NAME_MAX,
  TRIP_TEMPLATES_MAX,
  type SavedTemplate,
} from "../collab/savedTemplates";
import { Dialog } from "../components/Dialog";
import { Notice } from "../components/ui";
import type { PageEditor } from "./pageTemplates";
import { templateFromPage } from "./templateBlocks";

const SAVE_ERRORS = {
  empty: "사진 말고는 틀에 담을 내용이 없어요.",
  "too-big": "페이지가 너무 길어서 틀로 저장할 수 없어요. 줄을 줄여 주세요.",
  full: `틀은 한 여행에 ${TRIP_TEMPLATES_MAX}개까지 저장해요. 안 쓰는 틀을 지워 주세요.`,
} as const;

/**
 * 지금 페이지를 틀로 저장하고, 저장한 틀을 보고 지운다(결정 0101).
 * `canSave`가 거짓이면(빈 페이지의 `틀 정리`) 목록만 보인다.
 * 페이지 패널 안에서 열려도 화면 가운데에 뜨게 body에 그린다.
 */
export function SaveTemplateDialog({
  editor,
  tripDoc,
  category,
  me,
  participants,
  saved,
  canSave,
  onSaved,
  onClose,
}: {
  editor: PageEditor;
  tripDoc: Y.Doc;
  category: Category;
  me: Participant | null;
  participants: readonly Participant[];
  saved: readonly SavedTemplate[];
  canSave: boolean;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // 대화상자가 연 뒤 자기에게 초점을 둔다. 그다음 차례에 이름 칸으로 옮긴다.
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);
  const clean = cleanTemplateName(name);
  const meId = me?.id ?? "";
  const amOwner = me?.owner ?? false;

  const save = () => {
    if (!me || clean === "") {
      return;
    }
    const result = saveTemplate(
      tripDoc,
      { name: clean, category, blocks: templateFromPage(editor.document) },
      { participantId: me.id },
    );
    if (result === "saved") {
      onSaved(clean);
    } else {
      setError(SAVE_ERRORS[result]);
    }
  };

  const whoSaved = (template: SavedTemplate) => {
    if (template.by !== null && template.by === meId) {
      return "내가 저장";
    }
    const person = participants.find((p) => p.id === template.by);
    return person ? `${person.nickname} 저장` : "저장한 사람을 몰라요";
  };

  return createPortal(
    <Dialog
      title={canSave ? "틀로 저장" : "저장한 틀"}
      sub="이 여행 사람 모두가 빈 페이지에서 골라 써요."
      className="template-dialog"
      onClose={onClose}
    >
      {canSave && (
        <form
          className="template-save-form"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label className="field">
            틀 이름
            <input
              ref={input}
              className="input"
              value={name}
              maxLength={TEMPLATE_NAME_MAX}
              placeholder="예: 료칸 체크리스트"
              aria-describedby={`${id}-note`}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
            />
          </label>
          <p id={`${id}-note`} className="faint">
            지금 페이지를 그대로 담아요. 사진은 빼고 체크는 풀어요. 저장한 뒤
            페이지를 고쳐도 틀은 그대로예요.
          </p>
          {error !== null && <Notice tone="danger">{error}</Notice>}
          <div className="row template-save-actions">
            <button type="button" className="btn" onClick={onClose}>
              취소
            </button>
            <button
              type="submit"
              className="btn primary"
              disabled={clean === ""}
            >
              저장
            </button>
          </div>
        </form>
      )}

      <section className="template-saved" aria-labelledby={`${id}-saved`}>
        <h3 id={`${id}-saved`} className="section-title">
          저장한 틀 {saved.length}개
        </h3>
        {saved.length === 0 ? (
          <p className="faint">아직 저장한 틀이 없어요.</p>
        ) : (
          <ul className="template-saved-list">
            {saved.map((template) => (
              <li key={template.id}>
                <span className="template-saved-name">
                  <strong>{template.name}</strong>
                  <span className="faint">{whoSaved(template)}</span>
                </span>
                {canDeleteTemplate(template, meId, amOwner) &&
                  (confirming === template.id ? (
                    <span
                      className="row template-confirm"
                      role="group"
                      aria-label={`${template.name} 지우기`}
                    >
                      <span className="faint">되돌릴 수 없어요.</span>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => setConfirming(null)}
                      >
                        그대로 두기
                      </button>
                      <button
                        type="button"
                        className="btn small danger"
                        onClick={() => {
                          deleteSavedTemplate(tripDoc, template.id);
                          setConfirming(null);
                        }}
                      >
                        지우기
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn small"
                      aria-label={`${template.name} 틀 지우기`}
                      onClick={() => setConfirming(template.id)}
                    >
                      지우기
                    </button>
                  ))}
              </li>
            ))}
          </ul>
        )}
        {saved.some((t) => !canDeleteTemplate(t, meId, amOwner)) && (
          <p className="faint">남이 저장한 틀은 여행을 만든 사람이 지워요.</p>
        )}
      </section>
    </Dialog>,
    document.body,
  );
}
