import * as Y from "yjs";
import { tripMaps } from "./tripDoc";
import { coverHiddenStops } from "./undoStops";

// 되돌리기는 결정 0016의 '되돌리기'를 따른다.
// 이 기기에서 `origin`으로 쓴 변경만 되돌린다. 실시간 서버와 IndexedDB에서 온 변경은 출처가 달라서 들어가지 않는다.
// 같은 참여자라도 기기마다 출처가 달라서 따로 되돌린다.

export interface TripUndo {
  /** 이 기기의 출처 값. 여행 문서에 쓰는 모든 함수에 넘긴다. */
  readonly origin: symbol;
  /**
   * 마지막 단계 하나를 되돌린다. 바뀐 것이 있으면 true다.
   * 다른 사람이 이미 덮어써서 효과가 없어진 단계면 그 단계만 버리고 false다. 그 앞 단계는 건드리지 않는다.
   */
  undo(): boolean;
  /** 되돌린 단계 하나를 다시 한다. 바뀐 것이 있으면 true다. 효과가 없으면 그 단계만 버리고 false다. */
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  /** 다음에 되돌릴 단계를 알아보는 값. 방금 한 동작만 되돌리는 단추가 그 단계가 아직 맨 위인지 볼 때 쓴다. */
  lastStep(): object | null;
  /** canUndo나 canRedo가 바뀌면 부른다. 끄는 함수를 돌려준다. */
  onChange(listener: () => void): () => void;
  /** 문서 구독을 끊는다. 화면을 닫을 때 부른다. */
  destroy(): void;
}

/**
 * 여행 문서 하나에 되돌리기 하나를 만든다. 범위는 `tripMaps`의 모든 맵이다.
 * 댓글은 지우기만 되돌린다. 쓰기는 이 기기의 출처로 쓰지 않아서 들어가지 않는다(결정 0059).
 *
 * - 사용자 동작 하나(트랜잭션 하나)가 한 단계다. 연달아 한 동작을 묶지 않는다.
 * - 다른 사람이 더 나중에 쓴 값은 덮지 않는다.
 * - 한 번 누르면 한 단계만 꺼낸다. Yjs는 효과 없는 단계를 만나면 그 앞 단계까지 이어서 되돌리는데,
 *   그러면 화면 밖의 상관없는 핀이 사라질 수 있어서 막는다.
 */
export function createTripUndo(doc: Y.Doc): TripUndo {
  const origin = Symbol("tripcanvas.device");
  const manager = new Y.UndoManager(Object.values(tripMaps(doc)), {
    trackedOrigins: new Set([origin]),
    captureTimeout: 0,
    // 기본값이지만 적어 둔다. true면 되돌릴 때 다른 사람이 나중에 쓴 맵 값을 덮는다.
    ignoreRemoteMapChanges: false,
  });

  type StackName = "undoStack" | "redoStack";
  /** 꺼내는 동안 떼어 둔 아래 단계. 그동안에도 canUndo, canRedo가 맞게 답하도록 둔다. */
  let hidden: { name: StackName; items: Y.UndoManager[StackName] } | null =
    null;
  const hasSteps = (name: StackName) =>
    manager[name].length > 0 ||
    (hidden !== null && hidden.name === name && hidden.items.length > 0);

  const listeners = new Set<() => void>();
  let last = { canUndo: false, canRedo: false };
  // Yjs는 효과 없는 단계만 버리고 끝나면 이벤트를 보내지 않는다. 그래서 상태를 직접 비교해 알린다.
  const check = () => {
    if (hidden !== null) {
      return;
    }
    const now = {
      canUndo: hasSteps("undoStack"),
      canRedo: hasSteps("redoStack"),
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

  /**
   * 맨 위 단계 하나만 남기고 꺼낸다. Yjs의 undo(), redo()는 효과 없는 단계를 버린 뒤 스택이 빌 때까지
   * 다음 단계를 이어서 꺼내므로, 아래 단계를 잠시 떼어 두었다가 다시 붙인다.
   * 꺼내는 동안 Yjs는 반대쪽 스택에만 쌓는다. 떼어 둔 쪽 스택은 건드리지 않는다.
   */
  const popOne = (name: StackName, pop: () => unknown): boolean => {
    const stack = manager[name];
    if (stack.length === 0) {
      return false;
    }
    coverHiddenStops(stack.at(-1)!, tripMaps(doc).stops);
    const below = stack.splice(0, stack.length - 1);
    hidden = { name, items: below };
    try {
      return pop() !== null;
    } finally {
      hidden = null;
      // 펼침 연산자로 붙이면 단계가 아주 많을 때 호출 스택을 넘는다. 새 배열로 바꿔 끼운다.
      manager[name] = below.concat(manager[name]);
      check();
    }
  };

  return {
    origin,
    undo: () => popOne("undoStack", () => manager.undo()),
    redo: () => popOne("redoStack", () => manager.redo()),
    canUndo: () => hasSteps("undoStack"),
    canRedo: () => hasSteps("redoStack"),
    lastStep: () => manager.undoStack.at(-1) ?? null,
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
