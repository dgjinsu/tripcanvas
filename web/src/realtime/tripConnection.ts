import { HocuspocusProvider, WebSocketStatus } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import { tripDocumentName } from "../trip/links";

// 여행 문서 `trip:{여행 id}`를 실시간 서버와 이 기기의 IndexedDB에 함께 잇는다(결정 0014, docs/realtime.md).
// 문서 내용은 읽거나 쓰지 않는다. 그 일은 src/collab/의 순수 함수가 한다.

export type ConnectionStatus =
  /** 서버에 연결하는 중이다. */
  | "connecting"
  /** 연결했고 서버와 문서를 맞췄다. */
  | "synced"
  /** 연결했지만 아직 문서를 맞추는 중이다. */
  | "connected"
  /** 연결이 끊겼다. 공급자가 알아서 다시 연결한다. */
  | "disconnected"
  /** 서버가 토큰을 거절했다. */
  | "rejected";

export interface ConnectionState {
  status: ConnectionStatus;
  /** 서버가 읽기 전용으로 받았다. */
  readOnly: boolean;
  /** 이 기기에 저장된 문서를 불러왔다. IndexedDB를 못 쓰면 false로 남는다. */
  localLoaded: boolean;
}

export const INITIAL_CONNECTION_STATE: ConnectionState = {
  status: "connecting",
  readOnly: false,
  localLoaded: false,
};

export interface TripConnection {
  readonly doc: Y.Doc;
  getState(): ConnectionState;
  subscribe(listener: (state: ConnectionState) => void): () => void;
  destroy(): void;
}

export interface ConnectOptions {
  tripId: string;
  token: string;
  url: string;
}

/** IndexedDB 이름. 같은 기기의 다른 사이트 자료와 섞이지 않게 앞에 서비스 이름을 붙인다. */
export function localDatabaseName(tripId: string): string {
  return `tripcanvas.${tripDocumentName(tripId)}`;
}

export function connectTrip({
  tripId,
  token,
  url,
}: ConnectOptions): TripConnection {
  const doc = new Y.Doc();
  const listeners = new Set<(state: ConnectionState) => void>();
  let state = INITIAL_CONNECTION_STATE;
  let destroyed = false;

  const update = (patch: Partial<ConnectionState>) => {
    if (destroyed) {
      return;
    }
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  };

  // 서버보다 먼저 이 기기의 저장본을 문서에 넣는다. 끊긴 동안 고친 것도 다시 연결되면 합쳐진다.
  const local =
    typeof indexedDB === "undefined"
      ? null
      : new IndexeddbPersistence(localDatabaseName(tripId), doc);
  void local?.whenSynced.then(() => update({ localLoaded: true }));

  const provider = new HocuspocusProvider({
    url,
    name: tripDocumentName(tripId),
    document: doc,
    token,
    onStatus: ({ status }) => {
      if (state.status === "rejected") {
        return;
      }
      if (status === WebSocketStatus.Connected) {
        update({ status: provider.isSynced ? "synced" : "connected" });
      } else if (status === WebSocketStatus.Disconnected) {
        update({ status: "disconnected" });
      } else {
        update({ status: "connecting" });
      }
    },
    onAuthenticated: ({ scope }) => {
      update({ readOnly: scope === "readonly" });
    },
    onAuthenticationFailed: () => {
      update({ status: "rejected" });
    },
    onSynced: ({ state: synced }) => {
      if (synced && state.status !== "rejected") {
        update({ status: "synced" });
      }
    },
  });

  return {
    doc,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      destroyed = true;
      listeners.clear();
      provider.destroy();
      void local?.destroy();
      doc.destroy();
    },
  };
}
