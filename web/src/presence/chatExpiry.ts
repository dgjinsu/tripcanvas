// 받은 커서 채팅의 만료(결정 0056). 지우는 것은 보내는 쪽이 한다. 여기는 지웠다는 소식이 오지 못할 때를 위한 것이다.
import type { PresenceDevice } from "./awareness";

/**
 * 같은 글이 이만큼 바뀌지 않으면 없는 것으로 본다(ms). 보내는 쪽이 지우는 시간(CHAT_IDLE_MS)보다 넉넉하다.
 * 닫힘 신호 없이 끊긴 기기의 접속 상태는 약 30초 남는다. 그동안 글까지 남지 않게 한다.
 */
export const CHAT_STALE_MS = 8000;

export interface ChatExpiry {
  /** 오래된 글을 뺀 기기들 */
  fresh(devices: readonly PresenceDevice[]): PresenceDevice[];
  stop(): void;
}

/** 기기마다 시계가 달라 보낸 시각을 쓰지 않고 내 화면에 온 때부터 잰다. @param onStale 글이 오래됐다. 다시 그린다 */
export function createChatExpiry(onStale: () => void): ChatExpiry {
  const seen = new Map<
    number,
    { text: string; stale: boolean; timer: ReturnType<typeof setTimeout> }
  >();

  const forget = (clientId: number) => {
    clearTimeout(seen.get(clientId)?.timer);
    seen.delete(clientId);
  };

  return {
    fresh(devices) {
      const talking = new Set<number>();
      const result = devices.map((device) => {
        const { clientId, presence } = device;
        const { chat } = presence;
        if (chat === null) {
          return device;
        }
        talking.add(clientId);
        if (seen.get(clientId)?.text !== chat) {
          forget(clientId);
          const item = {
            text: chat,
            stale: false,
            timer: setTimeout(() => {
              item.stale = true;
              onStale();
            }, CHAT_STALE_MS),
          };
          seen.set(clientId, item);
        }
        return seen.get(clientId)?.stale
          ? { clientId, presence: { ...presence, chat: null } }
          : device;
      });
      for (const clientId of [...seen.keys()]) {
        if (!talking.has(clientId)) {
          forget(clientId);
        }
      }
      return result;
    },
    stop() {
      for (const clientId of [...seen.keys()]) {
        forget(clientId);
      }
    },
  };
}
