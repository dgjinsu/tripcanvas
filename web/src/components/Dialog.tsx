import { useEffect, useId, useRef, type ReactNode } from "react";
import "./dialog.css";

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Tab이 뒤 화면으로 나가지 않게 대화상자 안에서 돌린다 */
function keepTabInside(event: KeyboardEvent, dialog: HTMLElement) {
  const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const first = items[0];
  const last = items.at(-1);
  const active = document.activeElement;
  const outside = !dialog.contains(active);
  if (!first || !last) {
    event.preventDefault();
  } else if (
    event.shiftKey &&
    (outside || active === first || active === dialog)
  ) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (outside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * 화면 가운데에 뜨는 대화상자. 뒤를 흐리게 덮는다.
 * Esc와 바깥 누르기, 닫기 단추로 닫는다. 열면 대화상자로 포커스를 옮기고 닫으면 돌려놓는다.
 * 열려 있는 동안 Tab은 대화상자 안에서만 돈다.
 */
export function Dialog({
  title,
  sub,
  onClose,
  actions,
  className,
  children,
}: {
  title: string;
  sub?: ReactNode;
  onClose: () => void;
  /** 제목 줄 오른쪽에 둘 단추. 닫기 단추 앞에 놓인다 */
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    const before =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    ref.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
      } else if (event.key === "Tab" && ref.current) {
        keepTabInside(event, ref.current);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus();
    };
  }, []);

  return (
    <div
      className="scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={ref}
        className={className ? `dialog ${className}` : "dialog"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
      >
        <div className="dialog-head">
          <div className="dialog-heading">
            <h2 id={`${id}-title`} className="dialog-title">
              {title}
            </h2>
            {sub !== undefined && <span className="sub small">{sub}</span>}
          </div>
          {actions}
          <button
            type="button"
            className="icon-button"
            aria-label="닫기"
            onClick={onClose}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
