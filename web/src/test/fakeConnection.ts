import { act } from "@testing-library/react";
import { vi } from "vitest";
import * as Y from "yjs";
import type { AwarenessLike } from "../presence/awareness";
import type { ServerNotice } from "../realtime/serverNotice";
import type {
  ConnectionState,
  TrackedConnection,
} from "../realtime/tripConnection";

// 실시간 서버 없이 연결 상태를 흉내 낸다. 테스트 파일에서 아래처럼 바꿔 끼운다.
//
//   vi.mock("../realtime/tripConnection", async (importOriginal) => ({
//     ...(await importOriginal<object>()),
//     connectTrip: (await import("../test/fakeConnection")).fakeConnection.connectTrip,
//   }));

const listeners = new Set<(state: ConnectionState) => void>();
let awareness: AwarenessLike | null = null;
let state: ConnectionState = {
  status: "connecting",
  readOnly: false,
  localLoaded: false,
};

const fakeReconnect = vi.fn();
const unsentListeners = new Set<() => void>();
const noticeListeners = new Set<(notice: ServerNotice) => void>();
let unsent = false;
let docs: Y.Doc[] = [];

export const fakeConnection = {
  connectTrip: vi.fn(
    (options?: { prepare?: (doc: Y.Doc) => void }): TrackedConnection => {
      const doc = new Y.Doc();
      options?.prepare?.(doc);
      docs.push(doc);
      return {
        doc,
        awareness,
        getState: () => state,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        hasUnsent: () => unsent,
        subscribeUnsent: (listener) => {
          unsentListeners.add(listener);
          return () => unsentListeners.delete(listener);
        },
        subscribeNotices: (listener) => {
          noticeListeners.add(listener);
          return () => noticeListeners.delete(listener);
        },
        reconnect: fakeReconnect,
        destroy: () => undefined,
      };
    },
  ),

  /** 마지막으로 연결한 여행 문서. 남의 변경을 넣거나 쓴 내용을 본다 */
  lastDoc(): Y.Doc {
    const doc = docs.at(-1);
    if (doc === undefined) {
      throw new Error("아직 연결하지 않았다");
    }
    return doc;
  },

  /** 서버가 아직 받지 않은 내 변경이 있는지 바꾼다 */
  setUnsent(next: boolean) {
    unsent = next;
    act(() => {
      for (const listener of unsentListeners) {
        listener();
      }
    });
  },

  /** 실시간 서버가 상태 없는 메시지로 알린 것처럼 한다(결정 0091) */
  notify(notice: ServerNotice) {
    act(() => {
      for (const listener of noticeListeners) {
        listener(notice);
      }
    });
  },

  /** 화면의 `지금 연결`이 부른다. */
  reconnect: fakeReconnect,

  /** 연결 상태를 바꿔 화면에 알린다. */
  emit(patch: Partial<ConnectionState>) {
    state = { ...state, ...patch };
    act(() => {
      for (const listener of listeners) {
        listener(state);
      }
    });
  },

  /** 다음 연결에 이 접속 상태를 붙인다. `createAwarenessGroup`으로 만든 것을 넘긴다 */
  setAwareness(next: AwarenessLike | null) {
    awareness = next;
  },

  reset() {
    listeners.clear();
    unsentListeners.clear();
    noticeListeners.clear();
    unsent = false;
    docs = [];
    awareness = null;
    state = { status: "connecting", readOnly: false, localLoaded: false };
    fakeConnection.connectTrip.mockClear();
    fakeReconnect.mockClear();
  },
};
