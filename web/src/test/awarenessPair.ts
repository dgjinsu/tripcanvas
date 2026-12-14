import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

// 실시간 서버 없이 기기 여러 대의 접속 상태를 흉내 낸다. y-protocols의 진짜 Awareness를 쓰고,
// 한 기기가 바꾼 상태를 나머지 기기에 바로 넘긴다(서버 중계와 같다).
//
//   const [a, b] = createAwarenessGroup(2);
//   a.setLocalStateField("cursor", { lat, lng, t });
//   b.getStates().get(a.clientID)  // a의 상태
//   leave(a, [b]);                  // a가 나간다
//   destroyAwareness(a, b);         // 테스트 끝에 타이머를 끈다

const REMOTE = "remote";

export function createAwarenessGroup(count: number): Awareness[] {
  const group = Array.from({ length: count }, () => new Awareness(new Y.Doc()));
  for (const source of group) {
    source.on(
      "update",
      (
        {
          added,
          updated,
          removed,
        }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown,
      ) => {
        if (origin === REMOTE) {
          return;
        }
        const update = encodeAwarenessUpdate(source, [
          ...added,
          ...updated,
          ...removed,
        ]);
        for (const target of group) {
          if (target !== source) {
            applyAwarenessUpdate(target, update, REMOTE);
          }
        }
      },
    );
  }
  return group;
}

/** 기기가 나간다. 다른 기기에서 그 상태가 지워진다 */
export function leave(
  awareness: Awareness,
  others: readonly Awareness[],
): void {
  for (const other of others) {
    removeAwarenessStates(other, [awareness.clientID], REMOTE);
  }
}

export function destroyAwareness(...all: Awareness[]): void {
  for (const awareness of all) {
    awareness.destroy();
    awareness.doc.destroy();
  }
}
