import {
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type FocusEvent,
  type LiHTMLAttributes,
  type PointerEvent,
} from "react";
import { LINK_ROW_ATTRIBUTE } from "./pinLink";
import { PinLinkContext } from "./pinLinkContext";

const noSubscribe = () => () => undefined;

/** 마우스로 고른 초점은 잇지 않는다. 누른 줄은 카드가 열려 이미 이름표가 뜬다 */
function keyboardFocus(target: Element): boolean {
  try {
    return target.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * 지도 핀과 이어지는 목록의 한 줄(결정 0073).
 * 마우스를 올리거나 키보드 초점이 오면 지도에서 그 핀의 이름표를 띄운다.
 * 지도에서 그 핀에 마우스를 올리면 `data-linked`가 붙어 줄을 옅게 칠한다.
 * 이 줄만 저장소를 구독한다. 값이 바뀌어도 목록 전체를 다시 그리지 않는다.
 */
export function LinkedRow({
  pinId,
  children,
  ...props
}: { pinId: string } & LiHTMLAttributes<HTMLLIElement>) {
  const link = useContext(PinLinkContext);
  const linked = useSyncExternalStore(
    link?.subscribe ?? noSubscribe,
    () => link !== null && link.getSnapshot() === pinId,
  );
  const hover = useRef(false);
  const focus = useRef(false);
  const entered = useRef<string | null>(null);

  const sync = () => {
    if (!link) {
      return;
    }
    if (hover.current || focus.current) {
      entered.current = pinId;
      link.enter(pinId);
    } else if (entered.current !== null) {
      link.leave(entered.current);
      entered.current = null;
    }
  };

  // 올린 채로 줄이 사라지면(탭을 바꾸거나 남이 지움) 지도의 이름표를 남기지 않는다.
  useEffect(
    () => () => {
      if (link && entered.current !== null) {
        link.leave(entered.current);
        entered.current = null;
      }
    },
    [link],
  );

  return (
    <li
      {...props}
      {...{ [LINK_ROW_ATTRIBUTE]: pinId }}
      data-linked={linked ? "" : undefined}
      onPointerEnter={(event: PointerEvent<HTMLLIElement>) => {
        if (event.pointerType === "mouse") {
          hover.current = true;
          sync();
        }
      }}
      onPointerLeave={(event: PointerEvent<HTMLLIElement>) => {
        if (event.pointerType === "mouse") {
          hover.current = false;
          sync();
        }
      }}
      onFocus={(event: FocusEvent<HTMLLIElement>) => {
        focus.current = keyboardFocus(event.target);
        sync();
      }}
      onBlur={(event: FocusEvent<HTMLLIElement>) => {
        // 줄 안의 다른 단추로 옮겨 가면 그대로 둔다.
        if (!event.currentTarget.contains(event.relatedTarget)) {
          focus.current = false;
          sync();
        }
      }}
    >
      {children}
    </li>
  );
}
