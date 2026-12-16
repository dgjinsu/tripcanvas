// 글이 떠 있는 동안 커서가 비어도 글을 마지막 자리에 남긴다(결정 0056).
import type { PresenceCursor, PresenceDevice } from "./awareness";

/**
 * 기기마다 마지막으로 받은 커서를 기억한다. 글이 있는데 커서가 빈 기기에는 그 자리를 채워 돌려준다.
 * 포인터가 카드 위로 가거나 앱이 지도를 옮겨 커서를 쉬는 동안에도(결정 0048) 글이 사라지지 않는다.
 * 그 자리를 받은 적이 없으면 채우지 않는다. 새 자리를 달라고 하지도 않는다.
 */
export function createCursorMemory(): (
  devices: readonly PresenceDevice[],
) => PresenceDevice[] {
  let last = new Map<number, PresenceCursor>();
  return (devices) => {
    const next = new Map<number, PresenceCursor>();
    const filled = devices.map((device) => {
      const { clientId, presence } = device;
      const cursor = presence.cursor ?? last.get(clientId);
      if (!cursor) {
        return device;
      }
      next.set(clientId, cursor);
      return presence.cursor || presence.chat === null
        ? device
        : { clientId, presence: { ...presence, cursor } };
    });
    last = next;
    return filled;
  };
}
