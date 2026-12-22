import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Participant } from "../api/endpoints";
import type { Budget, BudgetPer } from "../collab/budget";
import type { Expense } from "../collab/expenses";
import { AmountInput } from "./AmountInput";
import {
  BUDGET_PER_LABELS,
  budgetChangedNote,
  budgetDraft,
  budgetToSave,
  buildBudgetView,
  checkBudgetDraft,
  type BudgetDraft,
} from "./ledgerStatsViews";

const PERS: readonly BudgetPer[] = ["trip", "person"];

/**
 * 가계부의 예산(결정 0099). 여행에 하나다. 남은 돈과 넘은 돈은 쓴 돈에서 계산한다.
 * 예산이 없으면 편집 권한에만 `예산 정하기`를 둔다.
 */
export function LedgerBudget({
  budget,
  expenses,
  participants,
  meId,
  canEdit,
  onSave,
}: {
  budget: Budget | null;
  expenses: readonly Expense[];
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  /** 통째로 쓴다. null이면 지운다 */
  onSave: (budget: Budget | null) => void;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // 폼을 연 때의 예산을 같이 둔다. 저장할 때 이것과 견준다(결정 0099).
  const [editing, setEditing] = useState<{
    opened: Budget | null;
    draft: BudgetDraft;
  } | null>(null);
  const open = (opened: Budget | null) =>
    setEditing({ opened, draft: budgetDraft(opened) });
  // 폼을 닫으면 연 단추로 초점을 돌려준다. 지우면 `예산 정하기`가 받는다.
  const returnFocus = useRef(false);
  useEffect(() => {
    if (editing === null && returnFocus.current) {
      returnFocus.current = false;
      box.current?.querySelector<HTMLElement>("[data-ledger-budget]")?.focus();
    }
  }, [editing]);
  const close = () => {
    returnFocus.current = true;
    setEditing(null);
  };

  if (editing !== null && canEdit) {
    return (
      <div ref={box}>
        <BudgetForm
          initial={editing.draft}
          canRemove={budget !== null}
          changedNote={budgetChangedNote(editing.opened, budget)}
          onSubmit={(next) => {
            const save = budgetToSave(editing.opened, next);
            if (save !== null) {
              onSave(save);
            }
            close();
          }}
          onRemove={() => {
            onSave(null);
            close();
          }}
          onCancel={close}
        />
      </div>
    );
  }
  if (budget === null) {
    return canEdit ? (
      <div ref={box} className="ledger-budget-empty">
        <button
          type="button"
          className="btn small"
          data-ledger-budget
          onClick={() => open(null)}
        >
          예산 정하기
        </button>
      </div>
    ) : null;
  }
  const view = buildBudgetView(budget, expenses, participants, meId);
  return (
    <div ref={box}>
      <section
        className={view.over ? "ledger-budget over" : "ledger-budget"}
        aria-labelledby={`${id}-title`}
      >
        <div className="row spread head-row">
          <h3 id={`${id}-title`}>
            예산 <span className="ledger-budget-per">{view.per}</span>
          </h3>
          {canEdit && (
            <button
              type="button"
              className="btn small"
              data-ledger-budget
              onClick={() => open(budget)}
            >
              예산 고치기
            </button>
          )}
        </div>
        <span className="ledger-bar" aria-hidden="true">
          <i style={{ width: `${view.fill * 100}%` }} />
        </span>
        <p className="ledger-budget-used">{view.used}</p>
        <p className="ledger-budget-left">{view.left}</p>
        {view.overPeople !== null && (
          <p className="ledger-budget-people">{view.overPeople}</p>
        )}
      </section>
    </div>
  );
}

function BudgetForm({
  initial,
  canRemove,
  changedNote,
  onSubmit,
  onRemove,
  onCancel,
}: {
  initial: BudgetDraft;
  canRemove: boolean;
  /** 폼을 연 뒤 남이 예산을 바꿨으면 알리는 글 */
  changedNote: string | null;
  onSubmit: (budget: Budget) => void;
  onRemove: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [submitted, setSubmitted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>("[data-field='amount']")?.focus();
  }, []);
  const result = checkBudgetDraft(draft);
  const error = submitted && !result.ok ? result.error : null;
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!result.ok) {
      setSubmitted(true);
      form.current
        ?.querySelector<HTMLElement>("[data-field='amount']")
        ?.focus();
      return;
    }
    onSubmit(result.budget);
  };
  const described = [
    ...(error === null ? [] : [`${id}-error`]),
    `${id}-hint`,
  ].join(" ");
  return (
    <form
      ref={form}
      className="ledger-form ledger-budget-form"
      aria-label="예산 정하기"
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      {changedNote !== null && (
        <p className="ledger-budget-note" role="status">
          {changedNote}
        </p>
      )}
      <div className="field">
        <span id={`${id}-per`}>무엇과 견줄까요?</span>
        <div className="segment" role="group" aria-labelledby={`${id}-per`}>
          {PERS.map((per) => (
            <button
              key={per}
              type="button"
              aria-pressed={draft.per === per}
              onClick={() => setDraft((d) => ({ ...d, per }))}
            >
              {BUDGET_PER_LABELS[per]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-amount`}>예산</label>
        <div className="ledger-amount-line">
          <AmountInput
            id={`${id}-amount`}
            decimals={0}
            value={draft.amount}
            onChange={(amount) => setDraft((d) => ({ ...d, amount }))}
            {...(error === null ? {} : { "aria-invalid": true })}
            aria-describedby={described}
          />
          <span aria-hidden="true">원</span>
        </div>
        {error !== null && (
          <span id={`${id}-error`} className="field-error">
            {error}
          </span>
        )}
        <span id={`${id}-hint`} className="faint">
          {draft.per === "trip"
            ? "모두 같이 쓸 돈이에요. 쓴 돈의 합과 견줘요."
            : "한 사람이 쓸 돈이에요. 사람마다 자기 몫과 견줘요."}
        </span>
      </div>
      <div className="ledger-form-actions">
        <button type="submit" className="btn primary">
          저장
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
        {canRemove && (
          <button type="button" className="btn danger" onClick={onRemove}>
            예산 지우기
          </button>
        )}
      </div>
    </form>
  );
}
