import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { Participant } from "../api/endpoints";
import {
  PACKING_ITEMS_MAX,
  PACKING_TEXT_MAX,
  type PackingItem,
} from "../collab/packing";
import { CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import {
  assigneeOptions,
  buildPackingGroups,
  packingIdeas,
  packingSummary,
  type AssigneeOption,
  type PackingRow,
} from "./packingViews";
import "./packing.css";

export interface PackingActions {
  /** 맨 뒤에 넣는다 */
  add: (text: string, each: boolean) => void;
  rename: (id: string, text: string) => void;
  /** 빈 글이면 맡은 사람을 비운다 */
  assign: (id: string, assignee: string) => void;
  check: (id: string, on: boolean) => void;
  /** 지우고 그 되돌리기 단계를 돌려준다. 지운 것이 없으면 null이다 */
  remove: (id: string) => object | null;
  /** 지우기가 아직 마지막 단계일 때만 되돌린다. 아니면 아무것도 하지 않는다 */
  undoRemove: (step: object) => void;
  /** 이 기기에서 여행 문서를 바꾸면 부른다. 렌더마다 같은 함수여야 한다 */
  onLocalChange: (listener: () => void) => () => void;
}

/**
 * 준비물 목록(결정 0060). 여행에 하나다. 휴대폰에서는 화면 가득 연다.
 * 체크는 각자 챙길 것이면 내 것만, 함께 챙길 것이면 모두의 것을 바꾼다.
 */
export function PackingPanel({
  items,
  ready,
  participants,
  meId,
  canEdit,
  actions,
  onClose,
}: {
  items: readonly PackingItem[];
  /** 여행 문서를 받았는지. 받기 전에는 준비물이 없다고 하지 않는다 */
  ready: boolean;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  actions: PackingActions;
  onClose: () => void;
}) {
  const id = useId();
  const groups = buildPackingGroups(items, participants, meId);
  const options = assigneeOptions(participants, meId);
  const summary = packingSummary(groups);
  const [box, handoff] = useFocusHandoff<HTMLElement>();
  // 빈 목록으로 시작했으면 자주 챙기는 것을 보여 준다. 이어서 여러 개를 넣도록 패널을 닫을 때까지 둔다.
  const [suggesting, setSuggesting] = useState(false);
  if (!suggesting && ready && items.length === 0) {
    setSuggesting(true);
  }
  // 방금 지운 준비물. 다른 것을 바꾸거나 남의 변경으로 다시 나타나면 치운다.
  const [removed, setRemoved] = useState<{
    id: string;
    text: string;
    step: object;
  } | null>(null);
  if (removed !== null && items.some((item) => item.id === removed.id)) {
    setRemoved(null);
  }
  const { onLocalChange } = actions;
  useEffect(
    () =>
      removed === null ? undefined : onLocalChange(() => setRemoved(null)),
    [removed, onLocalChange],
  );
  // 고치는 중인 글. 준비물 id가 키다. 남이 글이나 맡은 사람을 바꿔도 초안을 지킨다.
  // 줄이 다른 묶음으로 옮겨 가면 새로 그려지므로 줄 안에 두지 않는다.
  // `from`은 고치기를 열 때의 글이다. 그대로 저장하면 쓰지 않아 그사이 남이 고친 글을 지킨다.
  const [drafts, setDrafts] = useState<
    ReadonlyMap<string, { text: string; from: string }>
  >(new Map());
  const setDraft = (rowId: string, draft: string | null) =>
    setDrafts((current) => {
      const next = new Map(current);
      if (draft === null) {
        next.delete(rowId);
      } else {
        next.set(rowId, {
          text: draft,
          from: current.get(rowId)?.from ?? draft,
        });
      }
      return next;
    });
  // 맡은 사람을 바꾸면 줄이 다른 묶음으로 옮겨 가며 새로 그려진다. 초점을 그 줄로 돌려준다.
  const moved = useRef<string | null>(null);
  useEffect(() => {
    if (moved.current !== null) {
      const row = moved.current;
      moved.current = null;
      box.current
        ?.querySelector<HTMLElement>(`[data-packing-assign="${row}"]`)
        ?.focus();
    }
  });

  const list = (title: string, rows: readonly PackingRow[]) =>
    rows.length > 0 && (
      <section className="packing-group" aria-label={title}>
        <h3>{title}</h3>
        <ul>
          {rows.map((row) => (
            <Row
              key={row.id}
              row={row}
              options={options}
              canEdit={canEdit}
              draft={drafts.get(row.id)?.text ?? null}
              onDraft={(draft) => setDraft(row.id, draft)}
              onCheck={(on) => actions.check(row.id, on)}
              onAssign={(assignee) => {
                moved.current = row.id;
                actions.assign(row.id, assignee);
              }}
              onRename={(text) => {
                if (text !== drafts.get(row.id)?.from) {
                  actions.rename(row.id, text);
                }
              }}
              onRemove={() => {
                handoff();
                const step = actions.remove(row.id);
                setDraft(row.id, null);
                setRemoved(step && { id: row.id, text: row.text, step });
              }}
            />
          ))}
        </ul>
      </section>
    );

  return (
    <section
      ref={box}
      className="card packing-panel"
      aria-labelledby={`${id}-title`}
    >
      <div className="row spread head-row panel-head">
        <div>
          <h2 id={`${id}-title`} className="paste-title">
            준비물
          </h2>
          {summary !== null && <p className="sub">{summary}</p>}
        </div>
        <CloseButton onClick={onClose} />
      </div>
      {canEdit ? (
        <AddForm
          full={items.length >= PACKING_ITEMS_MAX}
          ideasFor={suggesting ? (each) => packingIdeas(items, each) : null}
          onAdd={actions.add}
        />
      ) : (
        items.length > 0 && (
          <p className="faint">보기 전용이라 체크할 수 없어요.</p>
        )
      )}
      {canEdit && removed !== null && (
        <div className="notice packing-removed">
          <span role="status">“{removed.text}” 지웠어요.</span>
          <button
            type="button"
            className="btn small"
            data-focus-next
            onClick={() => {
              moved.current = removed.id;
              // 남이 먼저 바꿔 효과가 없어도 치운다. 남겨 두면 다음에 누를 때 앞의 동작을 되돌린다.
              setRemoved(null);
              actions.undoRemove(removed.step);
            }}
          >
            되돌리기
          </button>
        </div>
      )}
      {items.length === 0 ? (
        <p className="faint">
          {!ready
            ? "준비물을 불러오는 중이에요."
            : canEdit
              ? "아직 준비물이 없어요. 여권처럼 저마다 챙길 것은 ‘각자’로 넣어요."
              : "아직 준비물이 없어요."}
        </p>
      ) : (
        <>
          {list("내가 챙길 것", groups.mine)}
          {list("맡은 사람 없음", groups.unassigned)}
          {list("다른 사람이 챙길 것", groups.others)}
        </>
      )}
    </section>
  );
}

/** 넣은 뒤에도 초점과 종류를 지킨다. 이어서 여러 개를 넣는다 */
function AddForm({
  full,
  ideasFor,
  onAdd,
}: {
  full: boolean;
  /** 누르면 바로 넣을 것. 보여 주지 않으면 null이다 */
  ideasFor: ((each: boolean) => string[]) | null;
  onAdd: (text: string, each: boolean) => void;
}) {
  const id = useId();
  const [each, setEach] = useState(false);
  const [text, setText] = useState("");
  const [added, setAdded] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const kinds = useRef<HTMLDivElement>(null);
  const ideas = ideasFor?.(each) ?? [];
  if (full) {
    return (
      <p className="notice" role="status">
        준비물은 {PACKING_ITEMS_MAX}개까지 넣을 수 있어요.
      </p>
    );
  }
  return (
    <form
      className="packing-add"
      onSubmit={(event) => {
        event.preventDefault();
        const value = text.trim();
        if (value !== "") {
          onAdd(value, each);
          setText("");
          setAdded(`${value} 넣었어요.`);
        }
        input.current?.focus();
      }}
    >
      <div
        ref={kinds}
        className="segment"
        role="group"
        aria-label="챙기는 방법"
      >
        {(
          [
            [false, "함께"],
            [true, "각자"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={each === value}
            onClick={() => setEach(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="faint" id={`${id}-help`}>
        {each
          ? "사람마다 따로 챙기고 따로 체크해요."
          : "한 사람이 챙기면 모두에게 체크돼요."}
      </p>
      <div className="packing-add-line">
        <input
          ref={input}
          className="input"
          aria-label="준비물"
          aria-describedby={`${id}-help`}
          placeholder={each ? "여권, 세면도구" : "버너, 구급약"}
          maxLength={PACKING_TEXT_MAX}
          enterKeyHint="done"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn primary">
          넣기
        </button>
      </div>
      {ideas.length > 0 && (
        <div className="packing-ideas" role="group" aria-label="자주 챙기는 것">
          <span className="faint">
            자주 챙기는 것이에요. 누르면 바로 넣어요.
          </span>
          <div className="category-picks">
            {ideas.map((idea) => (
              <button
                key={idea}
                type="button"
                className="category-pick"
                aria-label={`${idea} 넣기`}
                onClick={(event) => {
                  // 누른 칩은 사라진다. 옆 칩으로, 없으면 챙기는 방법으로 초점을 옮긴다.
                  // 입력칸으로 보내면 휴대폰에서 자판이 올라온다.
                  const chip = event.currentTarget;
                  const next =
                    chip.nextElementSibling ??
                    chip.previousElementSibling ??
                    kinds.current?.querySelector("[aria-pressed='true']");
                  if (next instanceof HTMLElement) {
                    next.focus();
                  }
                  onAdd(idea, each);
                  setAdded(`${idea} 넣었어요.`);
                }}
              >
                <span aria-hidden="true">+</span>
                {idea}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="visually-hidden" role="status">
        {added}
      </p>
    </form>
  );
}

function Row({
  row,
  options,
  canEdit,
  draft,
  onDraft,
  onCheck,
  onAssign,
  onRename,
  onRemove,
}: {
  row: PackingRow;
  options: readonly AssigneeOption[];
  canEdit: boolean;
  /** 고치는 중인 글. null이면 고치지 않는다 */
  draft: string | null;
  onDraft: (draft: string | null) => void;
  onCheck: (on: boolean) => void;
  onAssign: (assignee: string) => void;
  onRename: (text: string) => void;
  onRemove: () => void;
}) {
  const [box, handoff] = useFocusHandoff<HTMLLIElement>();
  // 고치는 동안 남이 맡은 사람을 바꾸면 줄이 새로 그려지며 초점이 사라진다. 다른 곳에 초점이 있으면 뺏지 않는다.
  const focusLostDraft = useEffectEvent(() => {
    if (draft !== null && document.activeElement === document.body) {
      box.current?.querySelector<HTMLElement>("[data-focus-next]")?.focus();
    }
  });
  useEffect(() => focusLostDraft(), []);
  const close = () => {
    handoff();
    onDraft(null);
  };
  const note = row.note !== null && (
    <span className="packing-note">{row.note}</span>
  );

  return (
    <li ref={box} className={row.checked ? "packing-row done" : "packing-row"}>
      <label className="packing-check">
        <input
          type="checkbox"
          aria-label={`${row.text} 챙겼어요`}
          checked={row.checked}
          disabled={!canEdit}
          onChange={(event) => onCheck(event.target.checked)}
        />
      </label>
      {draft !== null && canEdit ? (
        <form
          className="packing-edit"
          aria-label={`${row.text} 고치기`}
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.trim() !== "") {
              onRename(draft);
              close();
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              close();
            }
          }}
        >
          <input
            className="input"
            aria-label="준비물 이름"
            data-focus-next
            maxLength={PACKING_TEXT_MAX}
            enterKeyHint="done"
            value={draft}
            onChange={(event) => onDraft(event.target.value)}
          />
          <div className="packing-edit-actions">
            <button
              type="submit"
              className="btn small primary"
              disabled={draft.trim() === ""}
            >
              저장
            </button>
            <button type="button" className="btn small" onClick={close}>
              취소
            </button>
            <button
              type="button"
              className="btn small danger"
              onClick={onRemove}
            >
              지우기
            </button>
          </div>
        </form>
      ) : (
        <>
          {canEdit ? (
            <button
              type="button"
              className="packing-text"
              data-focus-next
              onClick={() => {
                handoff();
                onDraft(row.text);
              }}
            >
              <span className="packing-name">
                {row.text} <span className="visually-hidden">고치기</span>
              </span>{" "}
              {note}
            </button>
          ) : (
            <div className="packing-text">
              <span className="packing-name">{row.text}</span>
              {note}
            </div>
          )}
          {canEdit ? (
            <select
              className="packing-assign"
              aria-label={`${row.text} 맡은 사람`}
              data-packing-assign={row.id}
              value={row.assignee}
              onChange={(event) => onAssign(event.target.value)}
            >
              {!options.some((option) => option.value === row.assignee) && (
                <option value={row.assignee}>{row.assigneeLabel}</option>
              )}
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="faint">{row.assigneeLabel}</span>
          )}
        </>
      )}
    </li>
  );
}
