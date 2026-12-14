// 접속 중인 사람 목록을 React 밖에서 들고 있는다. 커서만 움직였을 때는 목록이 같아 알리지 않는다.
import {
  groupPeople,
  type AwarenessLike,
  type PresentPerson,
} from "./awareness";

export interface PeopleStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => PresentPerson[];
}

function keyOf(people: readonly PresentPerson[]): string {
  return JSON.stringify(
    people.map((p) => [p.id, p.nickname, p.color, p.isMe, p.clientIds]),
  );
}

export function createPeopleStore(awareness: AwarenessLike): PeopleStore {
  const compute = () => groupPeople(awareness.getStates(), awareness.clientID);
  const listeners = new Set<() => void>();
  let snapshot = compute();
  let key = keyOf(snapshot);

  const onChange = () => {
    const next = compute();
    const nextKey = keyOf(next);
    if (nextKey !== key) {
      snapshot = next;
      key = nextKey;
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  return {
    subscribe: (listener) => {
      if (listeners.size === 0) {
        awareness.on("change", onChange);
        // 처음 읽은 뒤 구독하기 전에 바뀌었을 수 있다.
        onChange();
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          awareness.off("change", onChange);
        }
      };
    },
    getSnapshot: () => snapshot,
  };
}
