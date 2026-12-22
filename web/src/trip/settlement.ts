// 공동 가계부의 몫과 정산 계산(결정 0064, 0100). React와 Yjs를 가져오지 않는다.
// 어느 화면에서나 같은 결과가 나오게 참여자 id의 코드 순서만 본다. 닉네임과 참여자 목록의 순서는 보지 않는다.
import { compareText } from "../collab/route";

export interface SharedCost {
  /** 원. 1 이상의 정수다 */
  amount: number;
  payer: string;
  /** 나눌 사람. 겹치지 않고 한 명 이상이다 */
  sharers: readonly string[];
}

export interface Balance {
  /** 낸 돈의 합 */
  paid: number;
  /** 몫의 합 */
  share: number;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/** 정산대로 이미 보낸 돈(결정 0100). 쓴 돈이 아니라서 낸 돈과 몫에는 들어가지 않는다 */
export interface SentMoney {
  from: string;
  to: string;
  /** 원. 1 이상의 정수다 */
  amount: number;
}

/** 이 수까지는 보내는 횟수가 가장 적은 답을 찾는다. 넘으면 사람 수보다 하나 적은 횟수까지만 줄인다 */
const EXACT_PEOPLE_MAX = 12;

/**
 * 한 줄의 돈을 나눈다. 몫의 합은 늘 금액과 같다.
 * 나누어떨어지지 않는 원은 1원씩 더 맡는다. 낸 사람이 먼저고, 그다음은 참여자 id 순서다.
 */
export function splitCost({
  amount,
  payer,
  sharers,
}: SharedCost): Map<string, number> {
  const people = [...sharers].sort(
    (a, b) => Number(b === payer) - Number(a === payer) || compareText(a, b),
  );
  const each = Math.floor(amount / people.length);
  const left = amount % people.length;
  return new Map(people.map((id, i) => [id, i < left ? each + 1 : each]));
}

/** 사람마다 낸 돈과 몫의 합. 돈을 냈거나 나눈 사람은 모두 들어간다. 여행에서 나간 사람도 빼지 않는다 */
export function balances(
  costs: readonly SharedCost[],
): ReadonlyMap<string, Balance> {
  const result = new Map<string, Balance>();
  const of = (id: string) => {
    const found = result.get(id) ?? { paid: 0, share: 0 };
    result.set(id, found);
    return found;
  };
  for (const cost of costs) {
    of(cost.payer).paid += cost.amount;
    for (const [id, share] of splitCost(cost)) {
      of(id).share += share;
    }
  }
  return result;
}

interface Debt {
  id: string;
  /** 받을 돈. 보낼 돈이면 음수다 */
  amount: number;
}

/**
 * 누가 누구에게 얼마를 더 보내면 되는지. 많이 보내는 것부터다.
 * 받을 돈은 `낸 돈 − 몫 + 보낸 돈 − 받은 돈`이다. 이미 보낸 돈(`sent`)만큼 빚이 준다(결정 0100).
 *
 * 서로 합이 0인 묶음이 많을수록 보내는 횟수가 준다. 묶음 하나는 사람 수보다 하나 적게 보내면 끝난다.
 */
export function settle(
  people: ReadonlyMap<string, Balance>,
  sent: readonly SentMoney[] = [],
): Transfer[] {
  const owed = new Map<string, number>();
  for (const [id, { paid, share }] of people) {
    owed.set(id, paid - share);
  }
  for (const { from, to, amount } of sent) {
    owed.set(from, (owed.get(from) ?? 0) + amount);
    owed.set(to, (owed.get(to) ?? 0) - amount);
  }
  const debts = [...owed]
    .map(([id, amount]) => ({ id, amount }))
    .filter((debt) => debt.amount !== 0)
    .sort((a, b) => compareText(a.id, b.id));
  const groups =
    debts.length <= EXACT_PEOPLE_MAX ? zeroSumGroups(debts) : [debts];
  return groups
    .flatMap(settleGroup)
    .sort(
      (a, b) =>
        b.amount - a.amount ||
        compareText(a.from, b.from) ||
        compareText(a.to, b.to),
    );
}

/** 합이 0인 묶음을 가장 많이 만든다. 사람의 부분 집합(비트)마다 만들 수 있는 묶음 수를 센다 */
function zeroSumGroups(debts: readonly Debt[]): Debt[][] {
  const size = 1 << debts.length;
  const sums = new Array<number>(size).fill(0);
  const counts = new Array<number>(size).fill(0);
  /** 이 집합에서 마지막에 넣은 사람 */
  const lasts = new Array<number>(size).fill(0);
  for (let set = 1; set < size; set += 1) {
    let best = -1;
    debts.forEach((debt, i) => {
      const bit = 1 << i;
      if ((set & bit) === 0) {
        return;
      }
      sums[set] = sums[set ^ bit]! + debt.amount;
      if (counts[set ^ bit]! > best) {
        best = counts[set ^ bit]!;
        lasts[set] = i;
      }
    });
    counts[set] = best + (sums[set] === 0 ? 1 : 0);
  }
  const groups: Debt[][] = [];
  for (let set = size - 1; set > 0;) {
    if (sums[set] === 0) {
      groups.push([]);
    }
    const last = lasts[set]!;
    groups.at(-1)!.push(debts[last]!);
    set ^= 1 << last;
  }
  return groups;
}

/** 가장 많이 보낼 사람이 가장 많이 받을 사람에게 보낸다. 보낼 때마다 한 사람 이상이 끝난다 */
function settleGroup(group: readonly Debt[]): Transfer[] {
  const left = group.map((debt) => ({ ...debt }));
  const transfers: Transfer[] = [];
  const top = (sign: 1 | -1) =>
    left.reduce<Debt | null>((best, debt) => {
      const amount = debt.amount * sign;
      if (amount <= 0) {
        return best;
      }
      const other = best === null ? 0 : best.amount * sign;
      return amount > other ||
        (amount === other && compareText(debt.id, best!.id) < 0)
        ? debt
        : best;
    }, null);
  for (;;) {
    const to = top(1);
    const from = top(-1);
    if (to === null || from === null) {
      return transfers;
    }
    const amount = Math.min(to.amount, -from.amount);
    to.amount -= amount;
    from.amount += amount;
    transfers.push({ from: from.id, to: to.id, amount });
  }
}
