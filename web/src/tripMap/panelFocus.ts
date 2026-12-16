// 오른쪽 패널(휴대폰은 카드와 화면 가득)을 열고 닫을 때의 키보드 초점. React 없이 쓴다.

export interface PanelFocus {
  /** 패널이 떴다. 연 단추를 기억하고 패널로 초점을 옮긴다. `target`이 있으면 그 칸으로 옮긴다 */
  enter(panel: HTMLElement, target?: HTMLElement | null): void;
  /** 패널이 사라지기 직전이다. 초점이 안에 있었으면 연 단추로 돌려준다 */
  leave(panel: HTMLElement): void;
}

/**
 * 패널에서 다른 패널로 넘어가면(핀 카드 → 핀 페이지) 처음 연 단추를 지킨다.
 * 초점이 패널 밖에 있으면 건드리지 않는다. 남이 핀을 지워 카드가 닫혀도 쓰던 칸에서 초점을 뺏지 않는다.
 * @param fallback 연 단추가 사라졌을 때 초점을 둘 곳
 */
export function createPanelFocus(
  fallback: () => HTMLElement | null,
): PanelFocus {
  let opener: HTMLElement | null = null;
  let returning = false;

  const giveBack = () => {
    if (!returning) {
      // 그사이 다른 패널이 떴다.
      return;
    }
    returning = false;
    if (opener === null) {
      return;
    }
    // 지도의 핀은 다시 그리면 새 요소가 된다. 같은 핀을 찾는다.
    const { pinId } = opener.dataset;
    const same =
      pinId === undefined
        ? null
        : document.querySelector<HTMLElement>(
            `[data-pin-id="${CSS.escape(pinId)}"]`,
          );
    for (const element of [opener, same, fallback()]) {
      element?.focus({ preventScroll: true });
      if (element && document.activeElement === element) {
        return;
      }
    }
  };

  return {
    enter(panel, target) {
      if (returning) {
        returning = false;
      } else {
        const active = document.activeElement;
        opener =
          active instanceof HTMLElement && active !== document.body
            ? active
            : null;
      }
      (target ?? panel).focus({ preventScroll: true });
    },
    leave(panel) {
      if (panel.contains(document.activeElement)) {
        returning = true;
        queueMicrotask(giveBack);
      }
    },
  };
}
