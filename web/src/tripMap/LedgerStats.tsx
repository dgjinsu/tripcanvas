import { useId, useMemo } from "react";
import type { Participant } from "../api/endpoints";
import type { Budget } from "../collab/budget";
import type { Expense } from "../collab/expenses";
import type { TripDay } from "../trip/days";
import { buildLedgerStats, type StatRow } from "./ledgerStatsViews";

/**
 * 쓴 돈의 통계(결정 0099). 분류별, Day별, 사람별 합을 원화로 보여 준다.
 * 저장하지 않고 쓴 돈의 목록에서 계산한다.
 */
export function LedgerStats({
  expenses,
  participants,
  meId,
  days,
  budget,
}: {
  expenses: readonly Expense[];
  participants: readonly Participant[];
  meId: string;
  days: readonly TripDay[];
  budget: Budget | null;
}) {
  const stats = useMemo(
    () => buildLedgerStats(expenses, participants, meId, days, budget),
    [expenses, participants, meId, days, budget],
  );
  return (
    <div className="ledger-stats">
      <StatList title="분류별" rows={stats.categories} />
      <StatList title="Day별" rows={stats.days} />
      <StatList
        title="사람별"
        note="몫은 그 사람이 쓴 돈이에요. 정산과 같은 계산이에요."
        rows={stats.people}
      />
    </div>
  );
}

function StatList({
  title,
  note,
  rows,
}: {
  title: string;
  note?: string;
  rows: readonly StatRow[];
}) {
  const id = useId();
  if (rows.length === 0) {
    return null;
  }
  return (
    <section className="ledger-stat" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`}>{title}</h3>
      {note !== undefined && <p className="faint">{note}</p>}
      <ul>
        {rows.map((row) => (
          <li key={row.key} className={row.over ? "over" : undefined}>
            <span className="ledger-stat-head">
              <span className="ledger-stat-label">{row.label}</span>
              <strong className="ledger-amount">{row.amount}</strong>
            </span>
            <span className="ledger-bar" aria-hidden="true">
              <i
                style={{
                  width: `${row.fill * 100}%`,
                  ...(row.color === null ? {} : { background: row.color }),
                }}
              />
            </span>
            <span className="ledger-stat-detail">
              <span>{row.detail}</span>
              {row.budget !== null && (
                <span className="ledger-stat-budget">{row.budget}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
