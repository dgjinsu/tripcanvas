import { act } from "@testing-library/react";
import { vi } from "vitest";
import * as Y from "yjs";
import type { AwarenessLike } from "../presence/awareness";
import type {
  ConnectionState,
  TripConnection,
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

export const fakeConnection = {
  connectTrip: vi.fn((): TripConnection => ({
    doc: new Y.Doc(),
    awareness,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    reconnect: fakeReconnect,
    destroy: () => undefined,
  })),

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
    awareness = null;
    state = { status: "connecting", readOnly: false, localLoaded: false };
    fakeConnection.connectTrip.mockClear();
    fakeReconnect.mockClear();
  },
};
