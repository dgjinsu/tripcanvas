import { useCallback, useEffect, useState } from "react";
import { createChatSession, type ChatSession } from "../presence/chatSession";
import type { ChatPresence } from "../presence/senders";
import { isChatKey } from "./shortcutKeys";

/** 열지 못한 까닭을 보여 주는 시간 */
const NOTE_MS = 4000;

export interface CursorChatControl {
  session: ChatSession;
  /** 열지 못한 까닭. 없으면 null */
  note: string | null;
  /** `/`면 입력칸을 열고 true를 돌려준다 */
  onKey: (event: KeyboardEvent) => boolean;
}

/** 커서 채팅을 여행 지도 화면에 잇는다(결정 0056). 보기 권한도 쓴다 */
export function useCursorChat({
  presence,
  online,
  mobile,
  mapHidden,
}: {
  /** useMapPresence가 돌려준 값. 렌더마다 같은 값이어야 한다 */
  presence: ChatPresence;
  /** 실시간 서버와 이어져 있다. 끊긴 동안의 글은 아무도 못 본다 */
  online: boolean;
  /** 휴대폰에는 커서가 없어 보기만 한다 */
  mobile: boolean;
  /** 지도를 덮는 화면(보드)이 열렸다 */
  mapHidden: boolean;
}): CursorChatControl {
  const [session] = useState(() => createChatSession({ say: presence.say }));
  const [note, setNote] = useState<string | null>(null);

  const usable = online && !mobile && !mapHidden;
  useEffect(() => {
    if (!usable) {
      session.cancel();
    }
  }, [session, usable]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        session.cancel();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      session.cancel();
    };
  }, [session]);

  useEffect(() => {
    if (note === null) {
      return;
    }
    const timer = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);

  const onKey = useCallback(
    (event: KeyboardEvent) => {
      if (mobile || !isChatKey(event)) {
        return false;
      }
      event.preventDefault();
      if (!online) {
        setNote("연결이 끊겨 있어 커서 옆에 글을 쓸 수 없어요.");
      } else if (mapHidden || presence.at() === null) {
        setNote("지도 위에 마우스를 두고 /를 누르면 커서 옆에 글을 써요.");
      } else {
        setNote(null);
        session.open();
      }
      return true;
    },
    [session, presence, online, mobile, mapHidden],
  );
  return { session, note, onKey };
}
