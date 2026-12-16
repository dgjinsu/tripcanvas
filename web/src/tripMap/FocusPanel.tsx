import {
  useLayoutEffect,
  useRef,
  type KeyboardEventHandler,
  type ReactNode,
} from "react";
import type { PanelFocus } from "./panelFocus";

/** 지도 위에 여는 패널. 열면 초점을 받고 닫으면 연 단추로 돌려준다(`panelFocus.ts`) */
export function FocusPanel({
  focus,
  label,
  className,
  initial,
  onKeyDown,
  children,
}: {
  focus: PanelFocus;
  /** 낭독기가 읽는 패널 이름 */
  label: string;
  className?: string;
  /** 패널 대신 초점을 받을 칸의 선택자. 휴대폰은 입력칸에 초점을 두면 자판이 뜬다 */
  initial?: string;
  onKeyDown?: KeyboardEventHandler;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel) {
      return;
    }
    focus.enter(
      panel,
      initial === undefined ? null : panel.querySelector<HTMLElement>(initial),
    );
    // 이 정리는 요소가 화면에서 빠지기 전에 돈다. 초점이 안에 있었는지 아직 알 수 있다.
    return () => focus.leave(panel);
  }, [focus, initial]);
  return (
    <div
      ref={ref}
      className={className ? `trip-panel ${className}` : "trip-panel"}
      role="group"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
