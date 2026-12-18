// 왼쪽 목록의 줄과 지도의 핀을 잇는다(결정 0073).
// 마우스를 올리거나 키보드 초점이 온 핀 id 하나만 화면 메모리에 둔다. 문서와 접속 상태에는 쓰지 않는다.
// TripMapScreen은 이 값을 구독하지 않는다. 지도 핀 층과 목록 줄만 구독해 자주 바뀌어도 화면 전체를 다시 그리지 않는다.
import type { Store } from "./stores";

/** 지금 이어 보이는 핀 id. 없으면 null이다 */
export interface PinLink extends Store<string | null> {
  /** 이 핀에 마우스를 올렸거나 초점이 왔다 */
  enter(id: string): void;
  /** 이 핀에서 벗어났다. 그사이 다른 핀으로 옮겨 갔으면 그대로 둔다 */
  leave(id: string): void;
}

export type PinLinkChange =
  { type: "enter"; id: string } | { type: "leave"; id: string };

/**
 * 다음 값을 정한다. 벗어난 핀이 지금 값일 때만 비운다.
 * 목록 줄에서 지도 핀으로 바로 옮기면 새 핀의 enter가 옛 줄의 leave보다 먼저 올 수 있다.
 */
export function nextLinked(
  current: string | null,
  change: PinLinkChange,
): string | null {
  if (change.type === "enter") {
    return change.id;
  }
  return current === change.id ? null : current;
}

export function createPinLink(): PinLink {
  let current: string | null = null;
  const listeners = new Set<() => void>();
  const apply = (change: PinLinkChange) => {
    const next = nextLinked(current, change);
    if (next === current) {
      return;
    }
    current = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: () => current,
    enter: (id) => apply({ type: "enter", id }),
    leave: (id) => apply({ type: "leave", id }),
  };
}

/** 세로 구간. 화면 좌표(getBoundingClientRect)다 */
export interface Span {
  top: number;
  bottom: number;
}

/** 줄을 끝에 딱 붙이지 않고 이만큼 띄운다 */
export const REVEAL_MARGIN_PX = 8;

/**
 * 같은 핀의 줄 가운데 하나라도 다 보이면 null이다. 아니면 첫 줄이 보이게 할 새 scrollTop을 돌려준다.
 * `view`는 목록이 보이는 구간이다. 위에 붙은 탭처럼 가리는 것은 부르는 쪽이 뺀다.
 * 줄이 보이는 구간보다 길면 줄의 위를 맞춘다.
 */
export function revealScrollTop(
  rows: readonly Span[],
  view: Span,
  scrollTop: number,
  margin = REVEAL_MARGIN_PX,
): number | null {
  const first = rows[0];
  if (
    first === undefined ||
    rows.some((row) => row.top >= view.top && row.bottom <= view.bottom)
  ) {
    return null;
  }
  const tall = first.bottom - first.top > view.bottom - view.top - margin * 2;
  if (first.top < view.top || tall) {
    return Math.max(0, scrollTop - (view.top - first.top) - margin);
  }
  return scrollTop + (first.bottom - view.bottom) + margin;
}

/** 목록 줄에 붙이는 속성. 지도에서 누른 핀의 줄을 찾는다 */
export const LINK_ROW_ATTRIBUTE = "data-link-pin";

/**
 * 지도에서 누른 핀의 줄이 목록에서 보이지 않으면 그 줄까지 민다.
 * `list`는 스크롤하는 목록 상자다. 위에 붙은 탭(`.tabs`)이 가리는 부분은 보이지 않는 것으로 본다.
 */
export function revealLinkedRow(list: HTMLElement, pinId: string): void {
  const rows = [
    ...list.querySelectorAll<HTMLElement>(`[${LINK_ROW_ATTRIBUTE}]`),
  ].filter((row) => row.getAttribute(LINK_ROW_ATTRIBUTE) === pinId);
  if (rows.length === 0) {
    return;
  }
  const box = list.getBoundingClientRect();
  const tabs = list.querySelector(".tabs")?.getBoundingClientRect();
  const view = {
    top: Math.max(box.top, tabs ? tabs.bottom : box.top),
    bottom: box.bottom,
  };
  const next = revealScrollTop(
    rows.map((row) => row.getBoundingClientRect()),
    view,
    list.scrollTop,
  );
  if (next !== null) {
    list.scrollTop = next;
  }
}
