import * as Y from "yjs";
import { tripMaps } from "./tripDoc";

// 되돌리기는 결정 0016의 '되돌리기'를 따른다.
// 이 기기에서 `origin`으로 쓴 변경만 되돌린다. 실시간 서버와 IndexedDB에서 온 변경은 출처가 달라서 들어가지 않는다.
// 같은 참여자라도 기기마다 출처가 달라서 따로 되돌린다.

export interface TripUndo {
  /** 이 기기의 출처 값. 여행 문서에 쓰는 모든 함수에 넘긴다. */
  readonly origin: symbol;
  /** 한 단계 되돌린다. 바뀐 것이 있으면 true다. */
  undo(): boolean;
  /** 되돌린 것을 한 단계 다시 한다. 바뀐 것이 있으면 true다. */
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** canUndo나 canRedo가 바뀌면 부른다. 끄는 함수를 돌려준다. */
  onChange(listener: () => void): () => void;
  /** 문서 구독을 끊는다. 화면을 닫을 때 부른다. */
  destroy(): void;
}

/**
 * 여행 문서 하나에 되돌리기 하나를 만든다. 범위는 pins, stops, votes, lodging 네 맵이다.
 *
 * - 사용자 동작 하나(트랜잭션 하나)가 한 단계다. 연달아 한 동작을 묶지 않는다.
 * - 다른 사람이 더 나중에 쓴 값은 덮지 않는다.
 * - 다른 사람 때문에 효과가 없어진 단계는 건너뛰고 그 앞 단계를 되돌린다. Yjs가 이렇게 한다.
 */
export function createTripUndo(doc: Y.Doc): TripUndo {
  const origin = Symbol("tripcanvas.device");
  const { pins, stops, votes, lodging } = tripMaps(doc);
  const manager = new Y.UndoManager([pins, stops, votes, lodging], {
    trackedOrigins: new Set([origin]),
    captureTimeout: 0,
    // 기본값이지만 적어 둔다. true면 되돌릴 때 다른 사람이 나중에 쓴 맵 값을 덮는다.
    ignoreRemoteMapChanges: false,
  });

  const listeners = new Set<() => void>();
  let last = { canUndo: false, canRedo: false };
  // Yjs는 효과 없는 단계만 버리고 끝나면 이벤트를 보내지 않는다. 그래서 상태를 직접 비교해 알린다.
  const check = () => {
    const now = {
      canUndo: manager.undoStack.length > 0,
      canRedo: manager.redoStack.length > 0,
    };
    if (now.canUndo === last.canUndo && now.canRedo === last.canRedo) {
      return;
    }
    last = now;
    for (const listener of Array.from(listeners)) {
      listener();
    }
  };
  manager.on("stack-item-added", check);
  manager.on("stack-item-popped", check);
  manager.on("stack-cleared", check);

  return {
    origin,
    undo() {
      const changed = manager.undo() !== null;
      check();
      return changed;
    },
    redo() {
      const changed = manager.redo() !== null;
      check();
      return changed;
    },
    canUndo: () => manager.canUndo(),
    canRedo: () => manager.canRedo(),
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      listeners.clear();
      manager.destroy();
    },
  };
}
