// 남의 커서 채팅을 낭독기에 알린다(결정 0056). 글자를 칠 때마다 읽지 않게, 멈춘 글만 한 번 넣는다.
import type { PresenceDevice } from "./awareness";

/** 글이 이만큼 바뀌지 않으면 알린다(ms). 글이 사라지는 시간보다 짧아야 한다 */
export const CHAT_SETTLE_MS = 1500;

interface Heard {
  text: string;
  timer: ReturnType<typeof setTimeout> | null;
  line: HTMLElement | null;
}

export interface ChatAnnouncer {
  update(devices: readonly PresenceDevice[]): void;
  stop(): void;
}

/** @param log role="log"인 요소. 글을 넣으면 낭독기가 읽는다. 사라진 글은 여기서도 뺀다 */
export function createChatAnnouncer(log: HTMLElement): ChatAnnouncer {
  const heard = new Map<number, Heard>();

  const forget = (clientId: number) => {
    const item = heard.get(clientId);
    if (item) {
      if (item.timer !== null) {
        clearTimeout(item.timer);
      }
      item.line?.remove();
      heard.delete(clientId);
    }
  };

  return {
    update(devices) {
      const talking = new Set<number>();
      for (const { clientId, presence } of devices) {
        const { participant, chat } = presence;
        if (!participant || chat === null) {
          continue;
        }
        talking.add(clientId);
        if (heard.get(clientId)?.text === chat) {
          continue;
        }
        forget(clientId);
        const item: Heard = { text: chat, timer: null, line: null };
        item.timer = setTimeout(() => {
          item.timer = null;
          item.line = document.createElement("p");
          item.line.textContent = `${participant.nickname}: ${chat}`;
          log.append(item.line);
        }, CHAT_SETTLE_MS);
        heard.set(clientId, item);
      }
      for (const clientId of [...heard.keys()]) {
        if (!talking.has(clientId)) {
          forget(clientId);
        }
      }
    },
    stop() {
      for (const clientId of [...heard.keys()]) {
        forget(clientId);
      }
    },
  };
}
