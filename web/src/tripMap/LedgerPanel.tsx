import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { Participant } from "../api/endpoints";
import type { Budget } from "../collab/budget";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_TEXT_MAX,
  EXPENSES_MAX,
  type Expense,
  type ExpenseFields,
} from "../collab/expenses";
import { KRW } from "../collab/money";
import {
  PAYMENTS_MAX,
  type Payment,
  type PaymentInput,
} from "../collab/payments";
import { CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { withSubject } from "../text/korean";
import { currencyOptions, rateUnit } from "../trip/currencies";
import type { TripDay } from "../trip/days";
import { EXPENSE_CATEGORY_LABELS } from "../trip/ledgerStats";
import {
  currencyDigits,
  formatMoney,
  rateDateText,
  rateText,
  rateUnitText,
} from "../trip/moneyText";
import {
  activePeople,
  buildLedger,
  changedFields,
  checkExpenseDraft,
  lastRate,
  newExpenseDraft,
  openExpense,
  personOptions,
  shareHint,
  wonHint,
  type ExpenseDraft,
  type Ledger,
  type LedgerPaymentRow,
  type LedgerRow,
  type LedgerTransfer,
  type OpenedExpense,
} from "./ledgerViews";
import { AmountInput } from "./AmountInput";
import { LedgerBudget } from "./LedgerBudget";
import { LedgerStats } from "./LedgerStats";
import type { RateBook } from "./rateBook";
import "./ledger.css";

export interface LedgerActions {
  /** 맨 뒤에 넣는다. 꽉 찼으면 false다 */
  add: (fields: ExpenseFields) => boolean;
  /** 넘긴 칸만 고친다 */
  update: (id: string, changes: Partial<ExpenseFields>) => void;
  /** 지우고 그 되돌리기 단계를 돌려준다. 지운 것이 없으면 null이다 */
  remove: (id: string) => object | null;
  /** 그 단계(지우기, 보낸 돈 적기)가 아직 마지막 단계일 때만 되돌린다. 아니면 아무것도 하지 않는다 */
  undoRemove: (step: object) => void;
  /** 정산 줄대로 보낸 돈을 적고 키와 되돌리기 단계를 돌려준다. 꽉 찼으면 null이다(결정 0100) */
  pay: (payment: PaymentInput) => { id: string; step: object } | null;
  /** 받은 사람이 받았다고 한다 */
  receive: (id: string) => void;
  /** 보낸 돈 기록을 지우고 그 되돌리기 단계를 돌려준다. 지운 것이 없으면 null이다 */
  removePayment: (id: string) => object | null;
  /** 이 기기에서 여행 문서를 바꾸면 부른다. 렌더마다 같은 함수여야 한다 */
  onLocalChange: (listener: () => void) => () => void;
  /** 예산을 통째로 쓴다. null이면 지운다(결정 0099) */
  setBudget: (budget: Budget | null) => void;
}

/** 환율을 어디서 얻었는지 칸 아래에 적는다. null이면 적지 않는다(원, 이미 있던 환율, 사람이 고친 환율) */
type RateNote =
  | { kind: "loading" }
  | { kind: "fetched"; date: string }
  | { kind: "last" }
  | { kind: "failed" }
  | null;

function rateNoteText(note: RateNote): string {
  switch (note?.kind) {
    case "loading":
      return "환율을 불러오는 중이에요.";
    case "fetched":
      return `${rateDateText(note.date)} 기준 환율이에요. 출처는 Frankfurter예요.`;
    case "last":
      return "환율을 불러오지 못해 이 여행에서 마지막에 쓴 환율을 넣었어요.";
    case "failed":
      return "환율을 불러오지 못했어요. 직접 적어 주세요.";
    default:
      return "";
  }
}

/** 원이 아니고 환율이 비었으면 불러와야 한다 */
const needsRate = (draft: ExpenseDraft) =>
  draft.currency !== KRW && draft.rate === "";

/**
 * 공동 가계부(결정 0064, 0094, 0099, 0100). 여행에 하나다. 휴대폰에서는 화면 가득 연다.
 * 합, 몫, 정산, 남은 예산, 통계는 저장하지 않고 쓴 돈의 목록에서 계산한다. 정산은 원화로만 한다.
 * 정산대로 보낸 돈은 쓴 돈과 따로 적고 정산에서만 뺀다.
 */
export function LedgerPanel({
  expenses,
  budget,
  payments,
  ready,
  title,
  days,
  participants,
  meId,
  canEdit,
  currency,
  rates,
  actions,
  onClose,
}: {
  expenses: readonly Expense[];
  /** 정산대로 보낸 돈(결정 0100) */
  payments: readonly Payment[];
  /** 여행의 예산. 없으면 null이다 */
  budget: Budget | null;
  /** 여행 문서를 받았는지. 받기 전에는 적은 돈이 없다고 하지 않는다 */
  ready: boolean;
  /** 여행 제목. 정산 글의 첫 줄에 쓴다 */
  title: string;
  days: readonly TripDay[];
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  /** 새 줄의 처음 통화. 해외 여행이면 그 나라 통화, 국내면 원이다 */
  currency: string;
  /** 오늘 기준 환율 */
  rates: RateBook;
  actions: LedgerActions;
  onClose: () => void;
}) {
  const id = useId();
  const dayCount = days.length;
  const money = { tripCurrency: currency, rates, expenses };
  const ledger = useMemo(
    () =>
      buildLedger(expenses, participants, meId, { title, dayCount }, payments),
    [expenses, participants, meId, title, dayCount, payments],
  );
  const box = useRef<HTMLElement>(null);
  // 누른 단추가 사라질 때 다음에 그린 화면에서 초점을 받을 요소.
  const nextFocus = useRef<string | null>(null);
  useEffect(() => {
    if (nextFocus.current !== null) {
      const selector = nextFocus.current;
      nextFocus.current = null;
      box.current?.querySelector<HTMLElement>(selector)?.focus();
    }
  });
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState("");
  // 방금 지운 줄. 다른 것을 바꾸거나 남의 변경으로 다시 나타나면 치운다.
  const [removed, setRemoved] = useState<{
    id: string;
    text: string;
    step: object;
  } | null>(null);
  if (removed !== null && expenses.some((e) => e.id === removed.id)) {
    setRemoved(null);
  }
  const { onLocalChange } = actions;
  useEffect(
    () =>
      removed === null ? undefined : onLocalChange(() => setRemoved(null)),
    [removed, onLocalChange],
  );
  // 방금 적거나 지운 보낸 돈. 정산이 사라져도 되돌리기가 남게 여기에 둔다.
  // 남이 지우거나 되살려 알린 것과 달라지면 치운다. 이 기기에서 다른 것을 바꿔도 치운다.
  const [paymentNotice, setPaymentNotice] = useState<PaymentNotice | null>(
    null,
  );
  if (
    paymentNotice !== null &&
    payments.some((p) => p.id === paymentNotice.id) !==
      (paymentNotice.kind === "paid")
  ) {
    setPaymentNotice(null);
  }
  useEffect(
    () =>
      paymentNotice === null
        ? undefined
        : onLocalChange(() => setPaymentNotice(null)),
    [paymentNotice, onLocalChange],
  );
  const full = expenses.length >= EXPENSES_MAX;
  // 목록과 통계 가운데 보는 것. 화면 상태다.
  const [view, setView] = useState<"list" | "stats">("list");

  return (
    <section
      ref={box}
      className="card ledger-panel"
      aria-labelledby={`${id}-title`}
    >
      <div className="row spread head-row panel-head">
        <h2 id={`${id}-title`} className="paste-title">
          가계부
        </h2>
        <CloseButton onClick={onClose} />
      </div>
      {expenses.length > 0 && (
        <dl className="ledger-summary">
          <div>
            <dt>쓴 돈</dt>
            <dd>{ledger.total}</dd>
          </div>
          <div>
            <dt>내 몫</dt>
            <dd>{ledger.myShare}</dd>
          </div>
        </dl>
      )}
      {expenses.length > 0 && ledger.currencies !== null && (
        <p className="faint ledger-currencies">
          원래 통화로 {ledger.currencies}
        </p>
      )}
      <LedgerBudget
        budget={budget}
        expenses={expenses}
        participants={participants}
        meId={meId}
        canEdit={canEdit}
        onSave={actions.setBudget}
      />
      {canEdit && full && (
        <p className="notice" role="status">
          {EXPENSES_MAX}개까지 적을 수 있어요.
        </p>
      )}
      {/* 적는 동안 남이 마지막 줄을 넣어도 적던 것을 지운 채 닫지 않는다 */}
      {canEdit &&
        (adding ? (
          <ExpenseForm
            label="쓴 돈 적기"
            initial={newExpenseDraft(meId, currency)}
            participants={participants}
            meId={meId}
            days={days}
            money={money}
            submitLabel="넣기"
            closeLabel="닫기"
            onSubmit={(fields) => {
              if (!actions.add(fields)) {
                return null;
              }
              setAdded(`${fields.text} ${formatMoney(fields.money)} 넣었어요.`);
              // 이어서 적는다. 낸 사람, Day, 통화와 환율은 이어지는 때가 많다.
              // 나눌 사람은 잘못 이어지면 돈이 틀려서 모두로 되돌린다.
              const { currency: next, rate } = fields.money;
              return {
                ...newExpenseDraft(fields.payer, next),
                rate: next === KRW ? "" : rateText(rate, rateUnit(next)),
                day: fields.day === null ? "" : String(fields.day),
              };
            }}
            onClose={() => {
              nextFocus.current = "[data-ledger-add]";
              setAdding(false);
            }}
          />
        ) : full ? null : (
          <button
            type="button"
            className="btn primary"
            data-ledger-add
            onClick={() => {
              setAdded("");
              setAdding(true);
            }}
          >
            쓴 돈 적기
          </button>
        ))}
      <p className="visually-hidden" role="status">
        {added}
      </p>
      {canEdit && removed !== null && (
        <div className="notice ledger-removed">
          <span role="status">“{removed.text}” 지웠어요.</span>
          <button
            type="button"
            className="btn small"
            data-ledger-undo
            onClick={() => {
              nextFocus.current = `[data-ledger-row="${removed.id}"]`;
              // 남이 먼저 바꿔 효과가 없어도 치운다. 남겨 두면 다음에 누를 때 앞의 동작을 되돌린다.
              setRemoved(null);
              actions.undoRemove(removed.step);
            }}
          >
            되돌리기
          </button>
        </div>
      )}
      {expenses.length === 0 ? (
        <p className="faint">
          {!ready
            ? "가계부를 불러오는 중이에요."
            : canEdit
              ? "아직 적은 돈이 없어요. 같이 쓴 돈을 적으면 누가 누구에게 보내면 되는지 알려 줘요."
              : "아직 적은 돈이 없어요."}
        </p>
      ) : (
        <>
          <div className="segment" role="group" aria-label="가계부 보기">
            <button
              type="button"
              aria-pressed={view === "list"}
              onClick={() => setView("list")}
            >
              목록
            </button>
            <button
              type="button"
              aria-pressed={view === "stats"}
              onClick={() => setView("stats")}
            >
              통계
            </button>
          </div>
          {view === "stats" ? (
            <LedgerStats
              expenses={expenses}
              participants={participants}
              meId={meId}
              days={days}
              budget={budget}
            />
          ) : (
            <ul className="ledger-list" aria-label="쓴 돈">
              {ledger.rows.map((row) => (
                <Row
                  key={row.expense.id}
                  row={row}
                  participants={participants}
                  meId={meId}
                  days={days}
                  money={money}
                  canEdit={canEdit}
                  onUpdate={(changes) =>
                    actions.update(row.expense.id, changes)
                  }
                  onRemove={() => {
                    nextFocus.current = "[data-ledger-undo]";
                    const step = actions.remove(row.expense.id);
                    setRemoved(
                      step && {
                        id: row.expense.id,
                        text: row.expense.text,
                        step,
                      },
                    );
                  }}
                />
              ))}
            </ul>
          )}
        </>
      )}
      {/* 쓴 돈을 모두 지워도 보낸 돈이 있으면 돌려줄 돈이 있다. 마지막 보낸 돈을 지웠으면 되돌리기를 보여 준다. 통계를 보는 동안은 감춘다 */}
      {(view === "list" || expenses.length === 0) &&
        (expenses.length > 0 ||
          payments.length > 0 ||
          paymentNotice !== null) && (
          <Settlement
            ledger={ledger}
            full={payments.length >= PAYMENTS_MAX}
            canEdit={canEdit}
            actions={actions}
            notice={paymentNotice}
            onNotice={setPaymentNotice}
          />
        )}
    </section>
  );
}

/** 폼이 통화와 환율을 고를 때 쓰는 것 */
interface MoneyContext {
  /** 고르는 목록의 맨 앞 통화 */
  tripCurrency: string;
  rates: RateBook;
  /** 환율을 불러오지 못할 때 이 여행에서 마지막에 쓴 환율을 찾는다 */
  expenses: readonly Expense[];
}

function Row({
  row,
  participants,
  meId,
  days,
  money,
  canEdit,
  onUpdate,
  onRemove,
}: {
  row: LedgerRow;
  participants: readonly Participant[];
  meId: string;
  days: readonly TripDay[];
  money: MoneyContext;
  canEdit: boolean;
  onUpdate: (changes: Partial<ExpenseFields>) => void;
  onRemove: () => void;
}) {
  const [box, handoff] = useFocusHandoff<HTMLLIElement>();
  // 고치기를 열 때의 값. 줄은 적은 순서라 남이 무엇을 바꿔도 자리와 초안을 지킨다.
  const [opened, setOpened] = useState<OpenedExpense | null>(null);
  const content = (
    <>
      <span className="ledger-text">
        <span className="ledger-name">{row.expense.text}</span>{" "}
        <span className="ledger-note">{row.note}</span>
      </span>{" "}
      <span className="ledger-money">
        <strong className="ledger-amount">{row.amount}</strong>
        {row.won !== null && <span className="ledger-won"> {row.won}</span>}
      </span>
    </>
  );
  if (opened !== null && canEdit) {
    return (
      <li ref={box}>
        <ExpenseForm
          label={`${opened.draft.text} 고치기`}
          initial={opened.draft}
          opened={opened}
          participants={participants}
          meId={meId}
          days={days}
          money={money}
          submitLabel="저장"
          closeLabel="취소"
          onSubmit={(fields) => {
            onUpdate(changedFields(opened.fields, fields));
            handoff();
            setOpened(null);
            return null;
          }}
          onClose={() => {
            handoff();
            setOpened(null);
          }}
          onRemove={onRemove}
        />
      </li>
    );
  }
  return (
    <li ref={box}>
      {canEdit ? (
        <button
          type="button"
          className="ledger-row"
          data-focus-next
          data-ledger-row={row.expense.id}
          onClick={() => setOpened(openExpense(row.expense, days.length))}
        >
          {content} <span className="visually-hidden">고치기</span>
        </button>
      ) : (
        <div className="ledger-row">{content}</div>
      )}
    </li>
  );
}

/** 한 줄을 적거나 고치는 폼. 열리면 첫 칸이 초점을 받는다 */
function ExpenseForm({
  label,
  initial,
  opened = null,
  participants,
  meId,
  days,
  money,
  submitLabel,
  closeLabel,
  onSubmit,
  onClose,
  onRemove,
}: {
  label: string;
  initial: ExpenseDraft;
  /** 고칠 때 연 줄. 칸 글이 그대로인 금액은 다시 읽지 않고 이 줄의 돈을 쓴다 */
  opened?: OpenedExpense | null;
  participants: readonly Participant[];
  meId: string;
  days: readonly TripDay[];
  money: MoneyContext;
  submitLabel: string;
  closeLabel: string;
  /** 이어서 적을 초안을 돌려준다. null이면 지금 초안을 그대로 둔다 */
  onSubmit: (fields: ExpenseFields) => ExpenseDraft | null;
  onClose: () => void;
  onRemove?: () => void;
}) {
  const id = useId();
  const { rates } = money;
  // 새 줄은 오늘 기준 환율로 채운다. 이 화면에서 한 시간 안에 받았으면 기다리지 않는다.
  const [draft, setDraft] = useState(() => {
    const known = needsRate(initial) ? rates.peek(initial.currency) : null;
    return known === null
      ? initial
      : { ...initial, rate: rateText(known.rate, rateUnit(initial.currency)) };
  });
  const [rateNote, setRateNote] = useState<RateNote>(() => {
    if (!needsRate(initial)) {
      return null;
    }
    const known = rates.peek(initial.currency);
    return known === null
      ? { kind: "loading" }
      : { kind: "fetched", date: known.date };
  });
  // 늦게 온 환율이 다른 통화나 사람이 고친 칸을 덮지 않게 한다.
  const rateRequest = useRef(0);
  const rateTouched = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  /** 환율을 받아 칸을 채운다. 못 받으면 이 여행에서 마지막에 쓴 환율을 넣는다 */
  const requestRate = (code: string) => {
    const request = rateRequest.current;
    const fill = (rate: number) =>
      setDraft((current) =>
        current.currency === code
          ? { ...current, rate: rateText(rate, rateUnit(code)) }
          : current,
      );
    rates.get(code).then(
      (found) => {
        if (request !== rateRequest.current || rateTouched.current) {
          return;
        }
        fill(found.rate);
        setRateNote({ kind: "fetched", date: found.date });
      },
      () => {
        if (request !== rateRequest.current || rateTouched.current) {
          return;
        }
        const last = lastRate(money.expenses, code);
        if (last === null) {
          setRateNote({ kind: "failed" });
          return;
        }
        fill(last);
        setRateNote({ kind: "last" });
      },
    );
  };
  useEffect(() => {
    if (needsRate(initial) && rates.peek(initial.currency) === null) {
      requestRate(initial.currency);
    }
    return () => {
      rateRequest.current += 1;
    };
    // 폼을 열 때 한 번만 부른다. 통화를 바꾸면 chooseCurrency가 부른다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseCurrency = (code: string) => {
    rateRequest.current += 1;
    rateTouched.current = false;
    const back = code === initial.currency && initial.rate !== "";
    const known = code === KRW || back ? null : rates.peek(code);
    const rate =
      code === KRW
        ? ""
        : back
          ? initial.rate
          : known === null
            ? ""
            : rateText(known.rate, rateUnit(code));
    setDraft((current) => ({ ...current, currency: code, rate }));
    if (code === KRW || back) {
      setRateNote(null);
    } else if (known !== null) {
      setRateNote({ kind: "fetched", date: known.date });
    } else {
      setRateNote({ kind: "loading" });
      requestRate(code);
    }
  };
  const everyone = activePeople(participants);
  const result = checkExpenseDraft(draft, everyone, opened);
  // 처음 보낼 때까지는 오류를 숨긴다. 한 번 보낸 뒤로는 고칠 때마다 다시 본다.
  const errors = submitted && !result.ok ? result.errors : {};
  const set = (patch: Partial<ExpenseDraft>) =>
    setDraft((current) => ({ ...current, ...patch }));
  // 내보낸 사람과 보기 권한인 사람은 이 줄에 이미 적혀 있거나, 고른 뒤에 나갔을 때만 보여 준다(결정 0103). 고른 채로 감추면 화면과 다른 값이 써진다.
  const people = personOptions(participants, meId, [
    ...(initial.sharers ?? []),
    ...(draft.sharers ?? []),
  ]);
  const payers = personOptions(participants, meId, [
    initial.payer,
    draft.payer,
  ]);
  const sharers = draft.sharers ?? everyone;
  const all = everyone.every((person) => sharers.includes(person));
  const hint = shareHint(draft.amount, sharers.length, draft.currency);
  const foreign = draft.currency !== KRW;
  const unit = rateUnit(draft.currency);
  const won = wonHint(draft, opened);
  const currencies = currencyOptions(money.tripCurrency, [
    initial.currency,
    draft.currency,
  ]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!result.ok) {
      setSubmitted(true);
      // 고칠 첫 칸으로 간다. 화면에 놓인 순서로 찾는다.
      [...event.currentTarget.querySelectorAll<HTMLElement>("[data-field]")]
        .find((element) => (element.dataset.field ?? "") in result.errors)
        ?.focus();
      return;
    }
    const next = onSubmit(result.fields);
    if (next !== null) {
      setDraft(next);
      setSubmitted(false);
      first.current?.focus();
    }
  };

  const error = (name: keyof typeof errors) =>
    errors[name] !== undefined && (
      <span id={`${id}-${name}-error`} className="field-error">
        {errors[name]}
      </span>
    );
  const invalid = (name: keyof typeof errors, hintId?: string) => {
    const described = [
      ...(errors[name] === undefined ? [] : [`${id}-${name}-error`]),
      ...(hintId === undefined ? [] : [hintId]),
    ].join(" ");
    return {
      ...(errors[name] === undefined ? {} : { "aria-invalid": true }),
      ...(described === "" ? {} : { "aria-describedby": described }),
    };
  };

  return (
    <form
      className="ledger-form"
      aria-label={label}
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="field">
        <label htmlFor={`${id}-text`}>무엇에 썼나요?</label>
        <input
          ref={first}
          id={`${id}-text`}
          className="input"
          data-field="text"
          placeholder="예: 저녁 회"
          maxLength={EXPENSE_TEXT_MAX}
          autoComplete="off"
          value={draft.text}
          onChange={(event) => set({ text: event.target.value })}
          {...invalid("text")}
        />
        {error("text")}
      </div>
      <div className="field" role="group" aria-labelledby={`${id}-category`}>
        <span id={`${id}-category`}>분류</span>
        <div className="category-picks">
          {EXPENSE_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              className="category-pick"
              aria-pressed={draft.category === category}
              onClick={() =>
                set({
                  category: draft.category === category ? null : category,
                })
              }
            >
              {EXPENSE_CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor={`${id}-amount`}>금액</label>
        <div className="ledger-amount-line">
          <select
            className="input ledger-currency"
            aria-label="통화"
            value={draft.currency}
            onChange={(event) => chooseCurrency(event.target.value)}
          >
            {currencies.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label}
              </option>
            ))}
          </select>
          <AmountInput
            id={`${id}-amount`}
            decimals={currencyDigits(draft.currency)}
            value={draft.amount}
            onChange={(amount) => set({ amount })}
            {...invalid("amount", won === null ? undefined : `${id}-won`)}
          />
        </div>
        {error("amount")}
        {won !== null && (
          <span id={`${id}-won`} className="faint">
            {won}
          </span>
        )}
      </div>
      {foreign && (
        <div className="field">
          <label htmlFor={`${id}-rate`}>환율</label>
          <div className="ledger-amount-line">
            <span aria-hidden="true">{rateUnitText(draft.currency, unit)}</span>
            <input
              id={`${id}-rate`}
              className="input"
              data-field="rate"
              inputMode="decimal"
              autoComplete="off"
              maxLength={20}
              value={draft.rate}
              onChange={(event) => {
                rateTouched.current = true;
                setRateNote(null);
                set({ rate: event.target.value });
              }}
              {...invalid("rate", `${id}-rate-unit`)}
            />
            <span aria-hidden="true">원</span>
          </div>
          <span id={`${id}-rate-unit`} className="visually-hidden">
            {`${formatMoney({ currency: draft.currency, amount: unit })}이 몇 원인지 적어요.`}
          </span>
          {error("rate")}
          <span className="faint" role="status">
            {rateNoteText(rateNote)}
          </span>
        </div>
      )}
      <div className="ledger-pair">
        <div className="field">
          <label htmlFor={`${id}-payer`}>낸 사람</label>
          <select
            id={`${id}-payer`}
            className="input"
            value={draft.payer}
            onChange={(event) => set({ payer: event.target.value })}
          >
            {payers.map((person) => (
              <option key={person.id} value={person.id}>
                {person.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-day`}>Day</label>
          <select
            id={`${id}-day`}
            className="input"
            value={draft.day}
            onChange={(event) => set({ day: event.target.value })}
          >
            <option value="">정하지 않음</option>
            {days.map((day) => (
              <option key={day.number} value={String(day.number)}>
                Day {day.number}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div
        className="field"
        role="group"
        aria-labelledby={`${id}-sharers`}
        aria-describedby={
          errors.sharers === undefined ? undefined : `${id}-sharers-error`
        }
      >
        <span id={`${id}-sharers`}>나눌 사람</span>
        <div className="category-picks">
          <button
            type="button"
            className="category-pick"
            data-field="sharers"
            aria-pressed={all}
            onClick={() => {
              const gone = sharers.filter((p) => !everyone.includes(p));
              set({
                // 나간 사람과 보기 권한인 사람은 저절로 넣거나 빼지 않는다.
                sharers: all
                  ? gone
                  : gone.length > 0
                    ? [...everyone, ...gone]
                    : initial.sharers === null
                      ? null
                      : everyone,
              });
            }}
          >
            모두
          </button>
          {people.map((person) => {
            const on = sharers.includes(person.id);
            return (
              <button
                key={person.id}
                type="button"
                className="category-pick"
                aria-pressed={on}
                onClick={() =>
                  set({
                    sharers: on
                      ? sharers.filter((p) => p !== person.id)
                      : [...sharers, person.id],
                  })
                }
              >
                {person.label}
              </button>
            );
          })}
        </div>
        {error("sharers")}
        {hint !== null && <span className="faint">{hint}</span>}
      </div>
      <div className="ledger-form-actions">
        <button type="submit" className="btn primary">
          {submitLabel}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          {closeLabel}
        </button>
        {onRemove && (
          <button type="button" className="btn danger" onClick={onRemove}>
            지우기
          </button>
        )}
      </div>
    </form>
  );
}

/** 방금 적거나 지운 보낸 돈. 되돌리기를 보여 준다 */
interface PaymentNotice {
  kind: "paid" | "removed";
  id: string;
  /** 알릴 글 */
  text: string;
  step: object;
  /** 되돌린 뒤 초점을 받을 요소 */
  back: string;
}

/**
 * 누가 누구에게 얼마를 더 보내면 되는지와 정산대로 보낸 돈(결정 0100). 보기 권한으로도 복사할 수 있다.
 * 정산 줄의 `보냈어요`는 그 줄의 금액 그대로 적는다. 묻지 않고 적고 되돌리기를 보여 준다.
 */
function Settlement({
  ledger,
  full,
  canEdit,
  actions,
  notice,
  onNotice: setNotice,
}: {
  ledger: Ledger;
  /** 보낸 돈이 꽉 찼다 */
  full: boolean;
  canEdit: boolean;
  actions: LedgerActions;
  /** 방금 적거나 지운 보낸 돈. 치우는 것은 `LedgerPanel`이 한다 */
  notice: PaymentNotice | null;
  onNotice: (notice: PaymentNotice | null) => void;
}) {
  const id = useId();
  const box = useRef<HTMLElement>(null);
  // 누른 단추가 사라질 때 다음에 그린 화면에서 초점을 받을 요소.
  const nextFocus = useRef<string | null>(null);
  useEffect(() => {
    if (nextFocus.current !== null) {
      const selector = nextFocus.current;
      nextFocus.current = null;
      box.current?.querySelector<HTMLElement>(selector)?.focus();
    }
  });
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  useEffect(() => {
    if (copied !== "done") {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  // 정산이 바뀌면 복사했다는 표시를 지운다. 단톡방에 붙인 글과 달라졌다.
  const [shown, setShown] = useState(ledger.text);
  if (shown !== ledger.text) {
    setShown(ledger.text);
    setCopied(null);
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(ledger.text);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  };
  const pay = (transfer: LedgerTransfer) => {
    const done = actions.pay(transfer.payment);
    if (done === null) {
      return;
    }
    nextFocus.current = "[data-payment-undo]";
    setNotice({
      kind: "paid",
      id: done.id,
      step: done.step,
      text: `${transfer.from} → ${transfer.to} ${transfer.amount} ${transfer.toMe ? "받았다고" : "보냈다고"} 적었어요.`,
      back: `[data-transfer="${transferKey(transfer)}"]`,
    });
  };
  const remove = (row: LedgerPaymentRow) => {
    const step = actions.removePayment(row.payment.id);
    if (step === null) {
      return;
    }
    nextFocus.current = "[data-payment-undo]";
    setNotice({
      kind: "removed",
      id: row.payment.id,
      step,
      text: `“${row.from} → ${row.to} ${row.amount}” 지웠어요.`,
      back: `[data-payment-row="${row.payment.id}"]`,
    });
  };
  return (
    <section
      ref={box}
      className="ledger-settlement"
      aria-labelledby={`${id}-title`}
    >
      <div className="row spread">
        <h3 id={`${id}-title`}>정산</h3>
        <button type="button" className="btn" onClick={() => void copy()}>
          정산 복사
        </button>
      </div>
      {canEdit && notice !== null && (
        <div className="notice ledger-removed">
          <span role="status">{notice.text}</span>
          <button
            type="button"
            className="btn small"
            data-payment-undo
            onClick={() => {
              nextFocus.current = notice.back;
              // 남이 먼저 바꿔 효과가 없어도 치운다. 남겨 두면 다음에 누를 때 앞의 동작을 되돌린다.
              setNotice(null);
              actions.undoRemove(notice.step);
            }}
          >
            되돌리기
          </button>
        </div>
      )}
      {ledger.transfers.length === 0 ? (
        <p className="faint">
          {ledger.settled ? "정산을 다 마쳤어요." : "서로 보낼 돈이 없어요."}
        </p>
      ) : (
        <ul>
          {ledger.transfers.map((transfer) => (
            <li
              key={transferKey(transfer)}
              className={transfer.mine ? "mine" : undefined}
            >
              <span className="ledger-people">
                <span aria-hidden="true">
                  {transfer.from} → {transfer.to}
                </span>
                <span className="visually-hidden">
                  {withSubject(transfer.from)} {transfer.to}에게
                </span>
              </span>
              <span className="ledger-amount">{transfer.amount}</span>
              {canEdit && !full && (
                <button
                  type="button"
                  className="btn small"
                  data-transfer={transferKey(transfer)}
                  aria-label={
                    transfer.toMe
                      ? `${transfer.from}에게서 ${transfer.amount} 받았어요`
                      : `${withSubject(transfer.from)} ${transfer.to}에게 ${transfer.amount} 보냈어요`
                  }
                  onClick={() => pay(transfer)}
                >
                  {transfer.toMe ? "받았어요" : "보냈어요"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && full && ledger.transfers.length > 0 && (
        <p className="faint">보낸 돈은 {PAYMENTS_MAX}개까지 적을 수 있어요.</p>
      )}
      <p
        className={copied === "failed" ? "field-error" : "faint"}
        role="status"
      >
        {copied === "done"
          ? "정산 글을 복사했어요."
          : copied === "failed"
            ? "복사하지 못했어요. 정산 글을 직접 골라 복사해 주세요."
            : ""}
      </p>
      {ledger.payments.length > 0 && (
        <>
          <h3 id={`${id}-sent`}>보낸 돈</h3>
          <ul className="ledger-payments" aria-labelledby={`${id}-sent`}>
            {ledger.payments.map((row) => (
              <PaymentRow
                key={row.payment.id}
                row={row}
                canEdit={canEdit}
                onReceive={() => {
                  nextFocus.current = `[data-payment-row="${row.payment.id}"]`;
                  actions.receive(row.payment.id);
                }}
                onRemove={() => remove(row)}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** 정산 줄마다 다른 값. 한 정산에서 같은 두 사람은 한 번만 나온다 */
function transferKey(transfer: LedgerTransfer): string {
  return `${transfer.payment.from}>${transfer.payment.to}`;
}

/** 보낸 돈 한 줄. 받은 사람이 나이고 확인 전이면 받았는지 묻는다 */
function PaymentRow({
  row,
  canEdit,
  onReceive,
  onRemove,
}: {
  row: LedgerPaymentRow;
  canEdit: boolean;
  onReceive: () => void;
  onRemove: () => void;
}) {
  const said = `${withSubject(row.from)} ${row.to}에게 ${row.amount}`;
  return (
    <li
      data-payment-row={row.payment.id}
      tabIndex={-1}
      className={canEdit && row.awaitingMe ? "asking" : undefined}
    >
      <span className="ledger-text">
        <span className="ledger-name">
          <span aria-hidden="true">
            {row.from} → {row.to}
          </span>
          <span className="visually-hidden">{said} 보냈어요</span>
        </span>
        <span className="ledger-note">{row.note}</span>
      </span>
      <span className="ledger-amount" aria-hidden="true">
        {row.amount}
      </span>
      {canEdit &&
        (row.awaitingMe ? (
          <span className="ledger-payment-actions">
            <button
              type="button"
              className="btn small primary"
              aria-label={`${row.from}에게서 ${row.amount} 받았어요`}
              onClick={onReceive}
            >
              받았어요
            </button>
            <button
              type="button"
              className="btn small"
              aria-label={`${row.from}에게서 ${row.amount} 안 받았어요`}
              onClick={onRemove}
            >
              안 받았어요
            </button>
          </span>
        ) : (
          <button
            type="button"
            className="btn small"
            aria-label={`${said} 보낸 기록 지우기`}
            onClick={onRemove}
          >
            지우기
          </button>
        ))}
    </li>
  );
}
