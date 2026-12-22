// '정할 것' 목록과 자리 카드의 계산(결정 0062). React 없이 계산만 한다.
import type { Lodging } from "../collab/lodging";
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import { canFillSlot } from "../collab/slots";
import type { Voter } from "../collab/votes";
import { formatClock } from "../trip/schedule";
import type { PinRow } from "./pinViews";
import { isPast } from "./voteEndViews";

type Votes = ReadonlyMap<string, readonly Voter[]>;

/** 정할 것 한 줄. 자리는 정한 뒤에도 남고, 숙소는 정하지 않은 밤만 있다 */
export type Decision =
  | {
      kind: "slot";
      id: string;
      /** 지금 Day. 빠졌으면 null이다 */
      day: number | null;
      /** "Day 1 · 2번째 · 방문 18:00" */
      where: string;
      title: string;
      /** 정했으면 true */
      done: boolean;
      /** "후보 3곳 · 최다 2표". 투표 마감이 있으면 마감 시각이나 마감됐다는 것을 붙인다(결정 0097) */
      note: string;
      /** 정하지 않았고 투표가 마감됐으면 true다. 아니면 없다 */
      ended?: true;
    }
  | { kind: "lodging"; night: number; note: string };

/** "후보 3곳 · 최다 2표". 맨 위가 둘 이상이면 동점이라고 적는다 */
export function candidatesText(ids: readonly string[], votes: Votes): string {
  if (ids.length === 0) {
    return "아직 후보가 없어요";
  }
  const counts = ids.map((id) => votes.get(id)?.length ?? 0);
  const top = Math.max(...counts);
  const tied = counts.filter((count) => count === top).length > 1;
  return [
    `후보 ${ids.length}곳`,
    top > 0 && (tied ? `${top}표로 동점` : `최다 ${top}표`),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "Day 1 · 2번째". Day가 없으면 "Day를 정하지 않음"이다 */
export function placeInRoute(route: Route, pinId: string): string {
  const day = route.dayOf.get(pinId);
  if (day === undefined) {
    return "Day를 정하지 않음";
  }
  return `Day ${day} · ${(route.days.get(day) ?? []).indexOf(pinId) + 1}번째`;
}

/** 자리 제목. 비어 있으면 "정할 자리"다 */
export function slotTitle(pin: Pin): string {
  return pin.slot?.title || "정할 자리";
}

/**
 * Day 순서로 늘어놓은 정할 것. 한 Day에서는 동선 순서고, 그날 밤 숙소가 맨 뒤다.
 * Day가 없는 자리는 끝에 둔다. `dayCount`는 여행 기간의 Day 수다.
 */
export function buildDecisions({
  pins,
  route,
  lodging,
  votes,
  dayCount,
  ends,
}: {
  pins: readonly Pin[];
  route: Route;
  lodging: Lodging;
  votes: Votes;
  dayCount: number;
  /** 투표 마감을 적을 때 준다. `cut`은 지난 마감 가운데 가장 늦은 때(`passedCut`), `text`는 마감 시각 글이다 */
  ends?: { cut: number; text: (endsAt: number) => string };
}): Decision[] {
  const slots = new Map(pins.flatMap((p) => (p.slot ? [[p.id, p]] : [])));
  const row = (id: string): Decision[] => {
    const pin = slots.get(id);
    if (!pin?.slot) {
      return [];
    }
    const { arriveAt, slot } = pin;
    const open = slot.choice === null;
    const endsAt = open && ends ? slot.ends?.endsAt : undefined;
    const ended = endsAt !== undefined && ends && isPast(endsAt, ends.cut);
    const endNote =
      endsAt === undefined || !ends
        ? null
        : ended
          ? "투표 마감"
          : `${ends.text(endsAt)} 마감`;
    return [
      {
        kind: "slot",
        id,
        day: route.dayOf.get(id) ?? null,
        where: [
          placeInRoute(route, id),
          arriveAt !== undefined && formatClock(arriveAt),
        ]
          .filter(Boolean)
          .join(" · "),
        title: slotTitle(pin),
        done: !open,
        note: [candidatesText(slot.picks, votes), endNote]
          .filter(Boolean)
          .join(" · "),
        ...(ended ? { ended: true as const } : {}),
      },
    ];
  };
  const stays = pins.filter((p) => p.category === "lodging").map((p) => p.id);
  const list: Decision[] = [];
  for (let day = 1; day <= dayCount; day += 1) {
    list.push(...(route.days.get(day) ?? []).flatMap(row));
    if (day < dayCount && !lodging.nights.has(day)) {
      const note = candidatesText(stays, votes);
      list.push({ kind: "lodging", night: day, note });
    }
  }
  return [...list, ...route.unscheduled.flatMap(row)];
}

/** 아직 정하지 않은 것의 수. 툴바 단추에 적는다 */
export function openCount(decisions: readonly Decision[]): number {
  return decisions.filter((d) => d.kind === "lodging" || !d.done).length;
}

/**
 * 자리에 넣을 수 있는 장소. 후보 장소와 이미 이 자리의 후보인 장소다.
 * 자리와 카테고리가 같은 것을 먼저 두고, 그 안에서는 받은 순서를 지킨다.
 */
export function slotOptions(slot: Pin, pins: readonly Pin[]): Pin[] {
  const picks = new Set(slot.slot?.picks);
  return pins
    .filter(
      (pin) =>
        canFillSlot(pin) &&
        (picks.has(pin.id) ||
          (pin.confirmed === undefined && pin.takenBy === undefined)),
    )
    .sort(
      (a, b) =>
        Number(b.category === slot.category) -
        Number(a.category === slot.category),
    );
}

/** 득표순. 표가 같으면 후보로 넣은 순서다 */
export function byVotes(rows: readonly PinRow[]): PinRow[] {
  return [...rows].sort((a, b) => b.voters.length - a.voters.length);
}
