// 동선 줄을 끌어 놓을 자리를 정한다. 끄는 동안은 이 화면의 상태에만 두고 문서에 쓰지 않는다.
// 손을 떼면 부르는 쪽이 collab/route.ts의 함수로 한 번만 쓴다(docs/realtime.md의 '드래그 중에는 기록하지 않는다').

/** 끌어 놓을 수 있는 자리 */
export type RouteDropTarget =
  /** Day 목록의 줄 사이. `index`는 끄는 핀을 뺀 목록에서의 자리다 */
  | { kind: "list"; day: number; index: number }
  /** Day 탭. 그 Day 맨 뒤로 간다 */
  | { kind: "day"; day: number }
  /** 후보 탭. Day를 뺀다 */
  | { kind: "unscheduled" };

/** 끄는 핀의 바로 앞과 뒤 핀 id. 맨 앞이면 before가, 맨 뒤면 after가 null이다 */
export interface Neighbors {
  before: string | null;
  after: string | null;
}

/** `list`에서 `pinId`를 빼고 `index` 자리에 넣을 때의 이웃 */
export function neighborsAt(
  list: readonly string[],
  pinId: string,
  index: number,
): Neighbors {
  const without = list.filter((id) => id !== pinId);
  const at = Math.max(0, Math.min(index, without.length));
  return { before: without[at - 1] ?? null, after: without[at] ?? null };
}

/**
 * 키보드로 한 칸 옮길 때의 이웃. `delta`는 -1(위)이나 1(아래)이다.
 * 목록에 없거나 이미 맨 앞·맨 뒤라 움직일 수 없으면 null이다.
 */
export function stepNeighbors(
  list: readonly string[],
  pinId: string,
  delta: -1 | 1,
): (Neighbors & { index: number }) | null {
  const current = list.indexOf(pinId);
  if (current < 0) {
    return null;
  }
  const index = current + delta;
  if (index < 0 || index >= list.length) {
    return null;
  }
  return { ...neighborsAt(list, pinId, index), index };
}

/**
 * 포인터 높이로 넣을 자리를 고른다. `mids`는 끄는 줄을 뺀 줄들의 세로 가운데(위에서부터)다.
 * 가운데보다 위면 그 줄 앞이다.
 */
export function dropIndex(mids: readonly number[], y: number): number {
  const index = mids.findIndex((mid) => y < mid);
  return index < 0 ? mids.length : index;
}

/** 끌어 놓는 자리를 표시하는 속성. 화면이 요소에 붙인다 */
export const DROP_ATTRIBUTES = {
  /** Day 목록(ul). 값은 Day 번호 */
  list: "data-route-list",
  /** Day 목록의 줄(li). 값은 핀 id */
  row: "data-route-row",
  /** Day 탭. 값은 Day 번호 */
  day: "data-drop-day",
  /** 후보 탭 */
  unscheduled: "data-drop-unscheduled",
} as const;

/**
 * 화면 좌표의 놓을 자리. 없으면 null이다. `pinId`는 끄는 핀이고 줄 자리를 셀 때 뺀다.
 * 포인터를 잡은 요소가 아니라 그 아래 보이는 요소로 판단한다. 자리 표시와 끄는 이름표는 CSS로 포인터를 받지 않게 둔다.
 */
export function findDropTarget(
  doc: Document,
  x: number,
  y: number,
  pinId: string,
): RouteDropTarget | null {
  const hit = doc.elementFromPoint?.(x, y);
  if (!hit) {
    return null;
  }
  const tab = hit.closest(
    `[${DROP_ATTRIBUTES.day}],[${DROP_ATTRIBUTES.unscheduled}]`,
  );
  if (tab) {
    const day = Number(tab.getAttribute(DROP_ATTRIBUTES.day));
    return tab.hasAttribute(DROP_ATTRIBUTES.unscheduled)
      ? { kind: "unscheduled" }
      : Number.isInteger(day) && day >= 1
        ? { kind: "day", day }
        : null;
  }
  const list = hit.closest(`[${DROP_ATTRIBUTES.list}]`);
  if (!list) {
    return null;
  }
  const day = Number(list.getAttribute(DROP_ATTRIBUTES.list));
  if (!Number.isInteger(day) || day < 1) {
    return null;
  }
  const mids = [...list.querySelectorAll(`[${DROP_ATTRIBUTES.row}]`)]
    .filter((row) => row.getAttribute(DROP_ATTRIBUTES.row) !== pinId)
    .map((row) => {
      const rect = row.getBoundingClientRect();
      return rect.top + rect.height / 2;
    });
  return { kind: "list", day, index: dropIndex(mids, y) };
}

export function sameDropTarget(
  a: RouteDropTarget | null,
  b: RouteDropTarget | null,
): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  if (a.kind === "list" && b.kind === "list") {
    return a.day === b.day && a.index === b.index;
  }
  if (a.kind === "day" && b.kind === "day") {
    return a.day === b.day;
  }
  return a.kind === b.kind;
}
