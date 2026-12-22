import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import type { Participant } from "../api/endpoints";
import {
  PACKING_COUNT_MAX,
  PACKING_GROUP_MAX,
  PACKING_ITEMS_MAX,
  PACKING_TEXT_MAX,
  type PackingChanges,
  type PackingItem,
} from "../collab/packing";
import { CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import {
  assigneeOptions,
  buildPackingGroups,
  buildPackingSections,
  draftChanges,
  draftFields,
  groupOptions,
  isMultiLine,
  packingIdeas,
  packingSummary,
  parsePackingLine,
  parsePackingLines,
  pasteNote,
  type AssigneeOption,
  type PackingDraftFields,
  type PackingRow,
  type PackingSection,
} from "./packingViews";
import "./packing.css";

export interface PackingActions {
  /** 그 묶음의 맨 뒤에 넣는다. 묶음이 없으면 null이다 */
  add: (
    text: string,
    each: boolean,
    group: string | null,
    count: number,
  ) => void;
  /** 여러 개를 한 번에 넣고 넣은 수를 돌려준다. 가득 차면 앞에서부터 남은 만큼만 넣는다 */
  addMany: (
    lines: readonly { text: string; count: number }[],
    each: boolean,
    group: string | null,
  ) => number;
  /** 넘긴 칸만 고친다. 묶음을 바꾸면 새 묶음의 맨 뒤로 간다 */
  edit: (id: string, changes: PackingChanges) => void;
  /** `group` 묶음의 `before`와 `after` 사이로 옮긴다 */
  move: (
    id: string,
    group: string | null,
    before: string | null,
    after: string | null,
  ) => void;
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

/** 묶음별로 보거나 사람별로 본다(결정 0098) */
type PackingView = "groups" | "people";

interface Draft extends PackingDraftFields {
  /** 고치기를 열 때의 값. 저장할 때 달라진 칸만 쓴다 */
  from: PackingDraftFields;
}

/** 줄 안의 순서 단추를 누를 수 있는지. 끝에 있으면 그쪽은 false다 */
interface RowMoves {
  up: boolean;
  down: boolean;
}

/**
 * 준비물 목록(결정 0060, 0098). 여행에 하나다. 휴대폰에서는 화면 가득 연다.
 * 체크는 각자 챙길 것이면 내 것만, 함께 챙길 것이면 모두의 것을 바꾼다.
 * 묶음별로 보면 묶음마다 모으고 순서를 바꿀 수 있다. 사람별로 보면 내가 챙길 것, 맡은 사람 없음, 다른 사람이 챙길 것이다.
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
  const groupList = `${id}-groups`;
  const groups = buildPackingGroups(items, participants, meId);
  const options = assigneeOptions(participants, meId);
  const summary = packingSummary(groups);
  const [box, handoff] = useFocusHandoff<HTMLElement>();
  // 빈 목록으로 시작했으면 자주 챙기는 것을 보여 준다. 이어서 여러 개를 넣도록 패널을 닫을 때까지 둔다.
  const [suggesting, setSuggesting] = useState(false);
  if (!suggesting && ready && items.length === 0) {
    setSuggesting(true);
  }
  // 보는 방법은 목록에 처음 준비물이 보일 때 한 번 정한다. 묶음이 있으면 묶음별이다.
  // 빈 목록에서 묶음을 정해 넣으면 묶음별로 보인다. 보는 동안 남이 묶음을 만들어도 바꾸지 않는다.
  const [view, setView] = useState<PackingView | null>(null);
  if (view === null && ready && items.length > 0) {
    setView(items.some((item) => item.group !== null) ? "groups" : "people");
  }
  const shown = view ?? "people";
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
  // 고치는 중인 값. 준비물 id가 키다. 남이 글이나 맡은 사람을 바꿔도 초안을 지킨다.
  // 줄이 다른 묶음으로 옮겨 가면 새로 그려지므로 줄 안에 두지 않는다.
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Draft>>(new Map());
  const changeDrafts = (
    rowId: string,
    next: (draft: Draft | undefined) => Draft | null,
  ) =>
    setDrafts((current) => {
      const copy = new Map(current);
      const draft = next(current.get(rowId));
      if (draft === null) {
        copy.delete(rowId);
      } else {
        copy.set(rowId, draft);
      }
      return copy;
    });
  // 줄이 다른 묶음으로 옮겨 가거나 순서가 바뀌면 새로 그려지며 초점을 잃는다. 그려진 뒤 이 요소들 가운데 처음 누를 수 있는 것으로 돌려준다.
  const refocus = useRef<string[] | null>(null);
  useEffect(() => {
    const selectors = refocus.current;
    if (selectors === null) {
      return;
    }
    refocus.current = null;
    for (const selector of selectors) {
      const target = box.current?.querySelector<HTMLElement>(selector);
      if (target && !(target as HTMLButtonElement).disabled) {
        target.focus();
        return;
      }
    }
  });

  const rowItem = (row: PackingRow, section: PackingSection | null) => {
    const draft = drafts.get(row.id) ?? null;
    const at = section?.rows.indexOf(row) ?? -1;
    return (
      <Row
        key={row.id}
        row={row}
        options={options}
        groupList={groupList}
        canEdit={canEdit}
        draft={draft}
        moves={
          section !== null && canEdit
            ? { up: at > 0, down: at < section.rows.length - 1 }
            : null
        }
        onMove={(step) => {
          if (section !== null) {
            moveRow(section, row, step);
          }
        }}
        onStart={() =>
          changeDrafts(row.id, () => ({
            ...draftFields(row),
            from: draftFields(row),
          }))
        }
        onDraft={(patch) =>
          changeDrafts(row.id, (current) =>
            current === undefined ? null : { ...current, ...patch },
          )
        }
        onCancel={() => changeDrafts(row.id, () => null)}
        onSave={() => {
          if (draft === null) {
            return;
          }
          const changes = draftChanges(draft, draft.from);
          if (changes.group !== undefined && shown === "groups") {
            refocus.current = [`[data-packing-text="${row.id}"]`];
          }
          if (Object.keys(changes).length > 0) {
            actions.edit(row.id, changes);
          }
          changeDrafts(row.id, () => null);
        }}
        onCheck={(on) => actions.check(row.id, on)}
        onAssign={(assignee) => {
          refocus.current = [`[data-packing-assign="${row.id}"]`];
          actions.assign(row.id, assignee);
        }}
        onRemove={() => {
          handoff();
          const step = actions.remove(row.id);
          changeDrafts(row.id, () => null);
          setRemoved(step && { id: row.id, text: row.text, step });
        }}
      />
    );
  };

  const list = (title: string, rows: readonly PackingRow[]) =>
    rows.length > 0 && (
      <section className="packing-group" aria-label={title}>
        <h3>{title}</h3>
        <ul>{rows.map((row) => rowItem(row, null))}</ul>
      </section>
    );

  /** 묶음 안에서 한 칸 옮긴다. 초점은 누른 단추에, 끝에 닿았으면 반대쪽 단추에 둔다 */
  const moveRow = (section: PackingSection, row: PackingRow, step: -1 | 1) => {
    const { rows } = section;
    const at = rows.indexOf(row);
    const [before, after] =
      step < 0
        ? [rows[at - 2]?.id ?? null, rows[at - 1]?.id ?? null]
        : [rows[at + 1]?.id ?? null, rows[at + 2]?.id ?? null];
    const [first, second] = step < 0 ? ["up", "down"] : ["down", "up"];
    refocus.current = [
      `[data-packing-move="${row.id}:${first}"]`,
      `[data-packing-move="${row.id}:${second}"]`,
    ];
    actions.move(row.id, section.group, before, after);
  };

  const sections = () =>
    buildPackingSections(items, participants, meId).map((section) => {
      const title = section.group ?? "묶음 없음";
      const { rows } = section;
      return (
        <section
          key={section.group ?? ""}
          className="packing-group"
          aria-label={title}
        >
          <h3>
            {title}{" "}
            <span className="packing-progress">
              {section.done}/{rows.length}
            </span>
          </h3>
          <ul>{rows.map((row) => rowItem(row, section))}</ul>
        </section>
      );
    });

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
      <datalist id={groupList}>
        {groupOptions(items).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {canEdit ? (
        <AddForm
          room={Math.max(0, PACKING_ITEMS_MAX - items.length)}
          items={items}
          groupList={groupList}
          ideasFor={suggesting ? (each) => packingIdeas(items, each) : null}
          onAdd={actions.add}
          onAddMany={actions.addMany}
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
              refocus.current = [`[data-packing-assign="${removed.id}"]`];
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
          <div
            className="segment packing-view"
            role="group"
            aria-label="보는 방법"
          >
            {(
              [
                ["groups", "묶음별"],
                ["people", "사람별"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={shown === value}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
          {shown === "groups" ? (
            sections()
          ) : (
            <>
              {list("내가 챙길 것", groups.mine)}
              {list("맡은 사람 없음", groups.unassigned)}
              {list("다른 사람이 챙길 것", groups.others)}
            </>
          )}
        </>
      )}
    </section>
  );
}

/** 넣은 뒤에도 초점과 종류, 묶음을 지킨다. 이어서 여러 개를 넣는다 */
function AddForm({
  room,
  items,
  groupList,
  ideasFor,
  onAdd,
  onAddMany,
}: {
  /** 더 넣을 수 있는 수 */
  room: number;
  items: readonly PackingItem[];
  groupList: string;
  /** 누르면 바로 넣을 것. 보여 주지 않으면 null이다 */
  ideasFor: ((each: boolean) => string[]) | null;
  onAdd: PackingActions["add"];
  onAddMany: PackingActions["addMany"];
}) {
  const id = useId();
  const [each, setEach] = useState(false);
  const [text, setText] = useState("");
  const [group, setGroup] = useState("");
  // 여러 줄 넣기 칸의 글. 한 줄씩 넣을 때는 null이다.
  const [bulk, setBulk] = useState<string | null>(null);
  const [added, setAdded] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const kinds = useRef<HTMLDivElement>(null);
  // 여러 줄 넣기를 열고 닫을 때 그 칸으로 초점을 옮긴다. 처음 그릴 때는 옮기지 않는다.
  const opened = useRef<boolean | null>(null);
  useEffect(() => {
    const now = bulk !== null;
    if (opened.current !== null && opened.current !== now) {
      (now ? area.current : input.current)?.focus();
    }
    opened.current = now;
  }, [bulk]);
  const ideas = ideasFor?.(each) ?? [];
  const groupValue = group.trim() === "" ? null : group.trim();
  if (room === 0) {
    return (
      <p className="notice" role="status">
        준비물은 {PACKING_ITEMS_MAX}개까지 넣을 수 있어요.
      </p>
    );
  }
  const paste = bulk === null ? null : parsePackingLines(bulk, items);
  const taking = paste === null ? 0 : Math.min(paste.lines.length, room);
  const addBulk = () => {
    if (paste === null || taking === 0) {
      return;
    }
    const count = onAddMany(paste.lines.slice(0, taking), each, groupValue);
    setAdded(`${count}개 넣었어요.`);
    setBulk(null);
  };
  return (
    <form
      className="packing-add"
      aria-label="준비물 넣기"
      onSubmit={(event) => {
        event.preventDefault();
        if (bulk !== null) {
          addBulk();
          return;
        }
        const line = parsePackingLine(text);
        if (line !== null) {
          onAdd(line.text, each, groupValue, line.count);
          setText("");
          setAdded(`${line.text} 넣었어요.`);
        }
        input.current?.focus();
      }}
    >
      <div className="packing-add-kind">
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
        <label className="packing-field">
          <span>묶음</span>
          <input
            className="input"
            list={groupList}
            placeholder="없음"
            maxLength={PACKING_GROUP_MAX}
            enterKeyHint="done"
            value={group}
            onChange={(event) => setGroup(event.target.value)}
          />
        </label>
      </div>
      <p className="faint" id={`${id}-help`}>
        {each
          ? "사람마다 따로 챙기고 따로 체크해요."
          : "한 사람이 챙기면 모두에게 체크돼요."}
      </p>
      {bulk === null ? (
        <>
          <div className="packing-add-line">
            <input
              ref={input}
              className="input"
              aria-label="준비물"
              aria-describedby={`${id}-help ${id}-many`}
              placeholder={each ? "여권, 세면도구" : "버너, 구급약"}
              maxLength={PACKING_TEXT_MAX}
              enterKeyHint="done"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onPaste={(event) => {
                const pasted = event.clipboardData.getData("text/plain");
                if (isMultiLine(pasted)) {
                  // 한 줄 칸은 줄바꿈을 지운다. 여러 줄 칸으로 옮겨 한 줄에 하나씩 넣는다.
                  event.preventDefault();
                  setBulk(text.trim() === "" ? pasted : `${text}\n${pasted}`);
                  setText("");
                }
              }}
            />
            <button type="submit" className="btn primary">
              넣기
            </button>
          </div>
          <p className="faint packing-many" id={`${id}-many`}>
            여러 줄을 붙여 넣으면 한꺼번에 넣어요.{" "}
            <button
              type="button"
              className="btn link"
              onClick={() => setBulk(text)}
            >
              여러 줄로 쓰기
            </button>
          </p>
        </>
      ) : (
        <div className="packing-bulk">
          <textarea
            ref={area}
            className="input"
            aria-label="여러 개 넣기"
            aria-describedby={`${id}-help ${id}-bulk`}
            rows={6}
            placeholder={"한 줄에 하나씩 써요.\n양말 x3\n충전기"}
            value={bulk}
            onChange={(event) => setBulk(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) {
                return;
              }
              if (event.key === "Escape") {
                event.stopPropagation();
                setBulk(null);
              } else if (
                event.key === "Enter" &&
                (event.ctrlKey || event.metaKey)
              ) {
                event.preventDefault();
                addBulk();
              }
            }}
          />
          <p className="faint" id={`${id}-bulk`}>
            {paste && pasteNote(paste, room)} 글 끝의 ‘x3’이나 ‘3개’는 개수로
            넣어요.
          </p>
          <div className="packing-bulk-actions">
            <button
              type="submit"
              className="btn primary"
              disabled={taking === 0}
            >
              {taking > 0 ? `${taking}개 넣기` : "넣기"}
            </button>
            <button type="button" className="btn" onClick={() => setBulk(null)}>
              한 줄씩 넣기
            </button>
          </div>
        </div>
      )}
      {bulk === null && ideas.length > 0 && (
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
                  onAdd(idea, each, groupValue, 1);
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
  groupList,
  canEdit,
  draft,
  moves,
  onMove,
  onStart,
  onDraft,
  onCancel,
  onSave,
  onCheck,
  onAssign,
  onRemove,
}: {
  row: PackingRow;
  options: readonly AssigneeOption[];
  groupList: string;
  canEdit: boolean;
  /** 고치는 중인 값. null이면 고치지 않는다 */
  draft: PackingDraftFields | null;
  /** 순서 단추. 묶음별로 볼 때만 있다 */
  moves: RowMoves | null;
  /** 묶음 안에서 한 칸 위(-1)나 아래(1)로 옮긴다 */
  onMove: (step: -1 | 1) => void;
  onStart: () => void;
  onDraft: (patch: Partial<PackingDraftFields>) => void;
  onCancel: () => void;
  onSave: () => void;
  onCheck: (on: boolean) => void;
  onAssign: (assignee: string) => void;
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
  const close = (save: boolean) => {
    handoff();
    if (save) {
      onSave();
    } else {
      onCancel();
    }
  };
  const note = row.note !== null && (
    <span className="packing-note">{row.note}</span>
  );
  const count = row.count > 1 && (
    <span className="packing-count">
      <span aria-hidden="true">× {row.count}</span>
      <span className="visually-hidden">{row.count}개</span>
    </span>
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
            if (draft.text.trim() !== "") {
              close(true);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.stopPropagation();
              close(false);
            }
          }}
        >
          <input
            className="input"
            aria-label="준비물 이름"
            data-focus-next
            maxLength={PACKING_TEXT_MAX}
            enterKeyHint="done"
            value={draft.text}
            onChange={(event) => onDraft({ text: event.target.value })}
          />
          <div className="packing-edit-fields">
            <label className="packing-field">
              <span>묶음</span>
              <input
                className="input"
                list={groupList}
                placeholder="없음"
                maxLength={PACKING_GROUP_MAX}
                enterKeyHint="done"
                value={draft.group}
                onChange={(event) => onDraft({ group: event.target.value })}
              />
            </label>
            <div className="packing-stepper" role="group" aria-label="개수">
              <button
                type="button"
                className="btn small"
                aria-label="개수 줄이기"
                disabled={draft.count <= 1}
                onClick={() => onDraft({ count: draft.count - 1 })}
              >
                −
              </button>
              <output aria-live="polite">{draft.count}개</output>
              <button
                type="button"
                className="btn small"
                aria-label="개수 늘리기"
                disabled={draft.count >= PACKING_COUNT_MAX}
                onClick={() => onDraft({ count: draft.count + 1 })}
              >
                +
              </button>
            </div>
          </div>
          {moves !== null && (
            <div className="packing-move" role="group" aria-label="순서">
              <button
                type="button"
                className="btn small"
                data-packing-move={`${row.id}:up`}
                disabled={!moves.up}
                onClick={() => onMove(-1)}
              >
                위로
              </button>
              <button
                type="button"
                className="btn small"
                data-packing-move={`${row.id}:down`}
                disabled={!moves.down}
                onClick={() => onMove(1)}
              >
                아래로
              </button>
            </div>
          )}
          <div className="packing-edit-actions">
            <button
              type="submit"
              className="btn small primary"
              disabled={draft.text.trim() === ""}
            >
              저장
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => close(false)}
            >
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
              data-packing-text={row.id}
              onClick={() => {
                handoff();
                onStart();
              }}
            >
              <span className="packing-name">
                {row.text} {count}{" "}
                <span className="visually-hidden">고치기</span>
              </span>{" "}
              {note}
            </button>
          ) : (
            <div className="packing-text">
              <span className="packing-name">
                {row.text} {count}
              </span>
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
