// 투표 마감의 계산(결정 0097). React 없이 계산만 한다.
import type { Pin, VoteEnd } from "../collab/pins";
import { hasFinalConsonant } from "../text/korean";
import { findTie, type PinRow } from "./pinViews";

/** 한 장소의 표가 따르는 마감 */
export interface PlaceVoteEnd {
  /** 마감하는 때. 따르는 자리에 마감이 없으면 null이다 */
  endsAt: number | null;
  /** 따르는 자리의 id. 후보 목록의 마감이면 null이다 */
  slotId: string | null;
}

/**
 * 장소마다 따르는 투표 마감. 후보 목록을 따르는데 후보 목록에 마감이 없는 장소는 넣지 않는다.
 *
 * - 정하지 않은 자리의 후보인 장소는 그 자리를 따른다. 여러 자리면 가장 이른 마감의 자리다.
 *   그 자리들에 마감이 없으면 후보 목록에 마감이 있어도 마감이 없다(`endsAt`이 null).
 * - 그 밖의 장소는 후보 목록의 마감을 따른다. 숙소 후보도 같다.
 * - 정한 자리는 투표가 끝났다. 그 자리의 마감은 아무것도 막지 않는다.
 *
 * `pins`는 `readTripPins`의 결과여야 한다. 자리의 후보가 채워져 있다.
 */
export function placeVoteEnds(
  pins: readonly Pin[],
  candidates: VoteEnd | null,
): Map<string, PlaceVoteEnd> {
  const ends = new Map<string, PlaceVoteEnd>();
  for (const pin of pins) {
    if (!pin.slot || pin.slot.choice !== null) {
      continue;
    }
    const endsAt = pin.slot.ends?.endsAt ?? null;
    for (const id of pin.slot.picks) {
      const known = ends.get(id);
      if (
        known === undefined ||
        (endsAt !== null && (known.endsAt === null || endsAt < known.endsAt))
      ) {
        ends.set(id, { endsAt, slotId: pin.id });
      }
    }
  }
  if (candidates !== null) {
    for (const pin of pins) {
      if (!pin.slot && !ends.has(pin.id)) {
        ends.set(pin.id, { endsAt: candidates.endsAt, slotId: null });
      }
    }
  }
  return ends;
}

/** 장소의 투표가 마감됐는지. `cut`은 `passedCut`의 값이다 */
export function isVoteEnded(
  ends: ReadonlyMap<string, PlaceVoteEnd>,
  pinId: string,
  cut: number,
): boolean {
  const endsAt = ends.get(pinId)?.endsAt ?? null;
  return endsAt !== null && isPast(endsAt, cut);
}

/**
 * 시계가 지나간 마감 가운데 가장 늦은 때. 없으면 0이다.
 * 마감은 이 값보다 늦지 않으면 지났다(`isPast`). 마감이 지날 때만 바뀌어서 화면이 그때만 다시 그린다.
 */
export function passedCut(times: readonly number[], now: number): number {
  let cut = 0;
  for (const time of times) {
    if (time <= now && time > cut) {
      cut = time;
    }
  }
  return cut;
}

/** 마감이 지났는지. `cut`은 `passedCut`의 값이다 */
export function isPast(endsAt: number, cut: number): boolean {
  return endsAt <= cut;
}

/** 화면이 지켜볼 마감 시각. 후보 목록과 정하지 않은 자리의 것이다. 작은 것부터, 겹치지 않게 */
export function voteEndTimes(
  pins: readonly Pin[],
  candidates: VoteEnd | null,
): number[] {
  const times = new Set<number>();
  if (candidates !== null) {
    times.add(candidates.endsAt);
  }
  for (const pin of pins) {
    if (pin.slot?.ends && pin.slot.choice === null) {
      times.add(pin.slot.ends.endsAt);
    }
  }
  return [...times].sort((a, b) => a - b);
}

/** 마감된 투표의 결과. 저절로 정하지 않고 사람에게 권하기만 한다 */
export type VoteResult =
  | { kind: "none" }
  | { kind: "top"; row: PinRow }
  | { kind: "tie"; rows: PinRow[] };

/** 득표순 줄에서 1등을 찾는다. 표가 없으면 `none`, 1등이 둘 이상이면 `tie`다 */
export function voteResult(rows: readonly PinRow[]): VoteResult {
  const top = rows[0];
  if (top === undefined || top.voters.length === 0) {
    return { kind: "none" };
  }
  const tie = findTie(rows);
  return tie.length > 0
    ? { kind: "tie", rows: tie }
    : { kind: "top", row: top };
}

/** `국밥집이에요`, `카페예요` */
export function withCopula(word: string): string {
  return `${word}${hasFinalConsonant(word) ? "이에요" : "예요"}`;
}
