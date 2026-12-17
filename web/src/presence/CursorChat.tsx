import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { MAP_AREA_ATTRIBUTE, type MapView, type Point } from "../map/mapView";
import { chatSide } from "./chatPlace";
import type { ChatSession } from "./chatSession";
import { CHAT_MAX } from "./chatText";
import "./presence.css";

/** 조합을 끝낸 Enter나 Esc가 한 번 더 오는 입력기가 있어 잠깐 기다렸다가 닫는다(ms). 그 키가 창으로 가지 않게 한다 */
const KEY_AGAIN_MS = 50;

/**
 * 내 커서 옆의 입력칸(결정 0056). 포인터를 따라다닌다. MapCanvas의 children으로 지도 상자 위에 둔다.
 * 마우스를 받지 않아 글을 쓰면서 지도를 움직일 수 있다. 친 글을 여기서만 구독해 지도 화면 전체를 다시 그리지 않는다.
 */
export function CursorChat({
  map,
  session,
  at,
  color,
}: {
  map: MapView;
  session: ChatSession;
  /** 지금 지도 위에 있는 포인터의 자리. 렌더마다 같은 함수여야 한다 */
  at: () => Point | null;
  color: string;
}) {
  const { open, text } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
  );
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const point = useRef<Point | null>(null);
  const enterWhileComposing = useRef(false);
  const shown = open || text !== "";

  const place = (next: Point) => {
    point.current = next;
    const box = boxRef.current;
    if (!box) {
      return;
    }
    const { container } = map;
    const side = chatSide(
      next,
      { width: container.clientWidth, height: container.clientHeight },
      { width: box.offsetWidth, height: box.offsetHeight },
    );
    box.style.transform = `translate(${next.x}px, ${next.y}px)`;
    box.classList.toggle("cursor-chat--left", side.left);
    box.classList.toggle("cursor-chat--up", side.up);
  };

  // 포인터를 따라다닌다. 지도를 떠나면 떠난 자리에 남는다. 남의 화면도 그렇게 보인다.
  useLayoutEffect(() => {
    if (!shown) {
      return;
    }
    const start = at() ?? point.current;
    if (start) {
      place(start);
    }
    const area =
      map.container.closest<HTMLElement>(`[${MAP_AREA_ATTRIBUTE}]`) ??
      map.container;
    const onMove = (event: PointerEvent) => {
      const rect = map.container.getBoundingClientRect();
      place({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    area.addEventListener("pointermove", onMove, true);
    return () => area.removeEventListener("pointermove", onMove, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- place는 ref만 읽는다
  }, [map, at, shown]);

  // 닫은 뒤에는 글이 줄을 바꿔 상자 크기가 달라진다.
  useLayoutEffect(() => {
    if (shown && point.current) {
      place(point.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- place는 ref만 읽는다
  }, [shown, open]);

  // 열면 초점을 받고, 닫으면 쓰던 곳으로 돌려준다. 그사이 사람이 다른 곳을 눌렀으면 그대로 둔다.
  useLayoutEffect(() => {
    if (!open) {
      return;
    }
    const before = document.activeElement;
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (
        before instanceof HTMLElement &&
        before !== document.body &&
        (now === null || now === document.body)
      ) {
        before.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // 지도나 다른 곳을 누르면 글만 남기고 닫는다. 지도는 누른 곳의 초점을 옮기지 않아 blur만으로는 모른다.
  useEffect(() => {
    if (!open) {
      return;
    }
    enterWhileComposing.current = false;
    const onDown = () => session.finish();
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [open, session]);

  if (!shown) {
    return null;
  }
  return (
    <div className="cursor-chat-layer">
      <div
        ref={boxRef}
        className="cursor-chat"
        style={{ "--cursor-color": color } as CSSProperties}
      >
        {open ? (
          <input
            ref={inputRef}
            className="cursor-chat-box"
            type="text"
            aria-label="커서 옆에 글 쓰기"
            placeholder="치는 대로 모두에게 보여요"
            autoComplete="off"
            maxLength={CHAT_MAX}
            value={text}
            onChange={(event) => session.type(event.target.value)}
            onBlur={() => session.finish()}
            onCompositionEnd={() => {
              if (enterWhileComposing.current) {
                enterWhileComposing.current = false;
                setTimeout(() => session.finish(), KEY_AGAIN_MS);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape" || event.code === "Escape") {
                // 카드와 따라가기는 그대로 둔다.
                event.preventDefault();
                event.stopPropagation();
                if (event.nativeEvent.isComposing) {
                  setTimeout(() => session.cancel(), KEY_AGAIN_MS);
                } else {
                  session.cancel();
                }
              } else if (event.nativeEvent.isComposing) {
                enterWhileComposing.current = event.code === "Enter";
              } else if (event.key === "Enter") {
                // 초점을 돌려받은 단추가 이 Enter로 눌리지 않게 한다.
                event.preventDefault();
                session.finish();
              }
            }}
          />
        ) : (
          <p className="cursor-chat-box" aria-hidden="true">
            {text}
          </p>
        )}
      </div>
    </div>
  );
}
