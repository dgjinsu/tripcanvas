import { HocuspocusProvider, WebSocketStatus } from "@hocuspocus/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";
import type { AwarenessLike } from "../presence/awareness";
import { tripDocumentName } from "../trip/links";
import { parseServerNotice, type ServerNotice } from "./serverNotice";

// 여행 문서 `trip:{여행 id}`와 핀 페이지 `page:{여행 id}:{핀 id}`를 실시간 서버와 이 기기의 IndexedDB에 함께 잇는다
// (결정 0014, 0028, docs/realtime.md).
// 문서 내용은 읽거나 쓰지 않는다. 그 일은 src/collab/의 순수 함수가 한다.

export type ConnectionStatus =
  /** 서버에 연결하는 중이다. */
  | "connecting"
  /** 연결했지만 아직 문서를 맞추는 중이다. */
  | "connected"
  /** 연결했고 서버와 문서를 맞췄다. 내 변경이 저장됐다는 뜻은 아니다. */
  | "synced"
  /** 연결이 끊겼다. 공급자가 알아서 다시 연결한다. 다시 잇는 시도 중에도 이 상태다. */
  | "disconnected"
  /** 서버가 문서를 열지 못했다(예: DB 재시작). 토큰은 그대로 두고 다시 시도한다. */
  | "unavailable"
  /** 서버가 토큰을 거절했다. 토큰을 바꿔야 한다. */
  | "rejected";

export interface ConnectionState {
  status: ConnectionStatus;
  /** 서버가 읽기 전용으로 받았다. 인증 응답 전에는 false라서 쓰기 막기는 토큰의 권한으로도 판단한다. */
  readOnly: boolean;
  /** 이 기기에 저장된 문서를 불러왔다. 기기 저장을 하지 않거나 IndexedDB를 못 쓰면 false로 남는다. */
  localLoaded: boolean;
}

export const INITIAL_CONNECTION_STATE: ConnectionState = {
  status: "connecting",
  readOnly: false,
  localLoaded: false,
};

/** 실시간 서버가 토큰을 거절할 때 보내는 이유. 이것만 토큰 문제로 본다. */
export const TOKEN_REJECTED_REASON = "permission-denied";

const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 30_000;
/** `waitForLocal`일 때 기기 저장본을 기다리는 가장 긴 시간 */
export const LOCAL_WAIT_MS = 2_000;

/** 문서를 다시 열기 전에 기다리는 시간. 1초부터 두 배씩 늘려 30초에서 멈춘다. */
export function retryDelay(attempt: number): number {
  return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** attempt);
}

export interface TripConnection {
  readonly doc: Y.Doc;
  /** 접속 상태(awareness). 커서, 보는 영역, 선택, 끄는 위치를 보낸다. 공급자가 주지 않으면 null이다. */
  readonly awareness: AwarenessLike | null;
  getState(): ConnectionState;
  subscribe(listener: (state: ConnectionState) => void): () => void;
  /**
   * 기다리지 않고 지금 다시 연결한다(화면의 `지금 연결`). 예약한 재시도가 있으면 당겨서 한다.
   * 토큰이 거절됐거나 닫은 뒤에는 아무것도 안 한다. 다음 재시도 간격은 처음부터 세지 않는다.
   */
  reconnect(): void;
  destroy(): void;
}

/** 내 변경을 서버가 받았는지도 알려 주는 연결. 넣고 바로 떠나는 화면(공유받기, 결정 0039)이 쓴다. */
export interface TrackedConnection extends TripConnection {
  // 화면이 useSyncExternalStore에 떼어 넘기므로 메서드가 아니라 함수 속성이다.
  /**
   * 서버가 아직 받았다고 알리지 않은 내 변경이 있다. 문서를 맞추기 전에도 true다.
   * 다시 연결하면 문서를 맞출 때까지 다시 true다. 한 번 false를 본 변경은 그 뒤로도 서버에 있다.
   *
   * 공급자가 변경마다 받는 확인을 세어 정한다. 소켓이 열리기 전에 쌓인 변경의 확인은 한 번 더 세어진다.
   * 그래서 false를 믿으려면 `waitForLocal`로 기기 저장본을 먼저 다 읽고 연결해야 한다.
   * DB에는 서버가 받은 뒤 10초 안에 저장된다.
   */
  hasUnsent: () => boolean;
  subscribeUnsent: (listener: () => void) => () => void;
  /**
   * 서버가 이 문서 연결에 알린 일을 듣는다(결정 0091). 여행 문서만 받는다.
   * 누가 나갔거나 내보내지면 `participants`가 온다. 탭을 닫거나 끊긴 것으로는 오지 않는다.
   */
  subscribeNotices: (listener: (notice: ServerNotice) => void) => () => void;
}

/** 공급자에게서 받는 알림. 테스트에서 공급자를 바꿔 끼울 수 있게 필요한 것만 둔다. */
export interface ProviderEvents {
  onStatus: (data: { status: WebSocketStatus }) => void;
  onAuthenticated: (data: { scope: string }) => void;
  onAuthenticationFailed: (data: { reason: string }) => void;
  onSynced: (data: { state: boolean }) => void;
  /** 서버가 받았다고 알리지 않은 변경 수. 다시 연결하면 문서를 다 맞출 때까지 0이 되지 않는다. */
  onUnsyncedChanges: (data: { number: number }) => void;
  /** 소켓이 닫혔거나, 서버가 이 문서의 연결만 닫았다. */
  onClose: () => void;
  /** 서버가 보낸 상태 없는 메시지. 문서와 접속 상태에 들지 않는다(결정 0091) */
  onStateless: (data: { payload: string }) => void;
}

export interface ProviderLike {
  readonly isSynced: boolean;
  /** Hocuspocus 공급자의 접속 상태. 테스트용 가짜는 없어도 된다. */
  readonly awareness?: AwarenessLike | null;
  /** 열린 소켓에 토큰을 다시 보내고 문서를 다시 맞춘다. 이미 인증됐거나 소켓이 닫혔으면 아무것도 안 한다. */
  authenticate(): Promise<void>;
  /** 끊긴 소켓을 기다리지 않고 바로 다시 연다. 이미 연결됐으면 아무것도 안 한다. */
  connect(): Promise<unknown>;
  destroy(): void;
}

export interface ProviderOptions extends ProviderEvents {
  url: string;
  name: string;
  token: string;
  document: Y.Doc;
}

export interface LocalStoreLike {
  readonly whenSynced: Promise<unknown>;
  destroy(): Promise<void>;
}

export interface DocumentConnectOptions {
  /** 문서 이름. `trip:{여행 id}`나 `page:{여행 id}:{핀 id}`다 */
  name: string;
  token: string;
  url: string;
  /**
   * 이 기기에 문서를 저장할지. 편집 권한일 때만 저장한다.
   * 보기 연결은 서버가 변경을 받지 않으므로, 기기에만 남은 내용을 서버와 같은 것처럼 보여 주지 않게 한다.
   */
  persistLocally: boolean;
  /**
   * 기기 저장본을 다 읽은 뒤에 서버에 연결한다. `hasUnsent`를 믿어야 하는 화면만 켠다.
   * IndexedDB가 답하지 않으면 `LOCAL_WAIT_MS`만 기다린다. 연결하기 전의 `awareness`는 null이다.
   */
  waitForLocal?: boolean;
  createProvider?: (options: ProviderOptions) => ProviderLike;
  createLocalStore?: (name: string, doc: Y.Doc) => LocalStoreLike | null;
  /** 문서를 만들자마자, 기기 저장본과 서버보다 먼저 부른다. 핀 페이지는 여기서 씨앗을 넣는다(결정 0028) */
  prepare?: (doc: Y.Doc) => void;
}

export interface ConnectOptions extends Omit<DocumentConnectOptions, "name"> {
  tripId: string;
}

/** IndexedDB 이름. 같은 기기의 다른 사이트 자료와 섞이지 않게 앞에 서비스 이름을 붙인다. */
export function localDatabaseName(tripId: string): string {
  return documentDatabaseName(tripDocumentName(tripId));
}

/** 문서 이름으로 짓는 IndexedDB 이름. 핀 페이지는 `tripcanvas.page:{여행 id}:{핀 id}`다. */
export function documentDatabaseName(name: string): string {
  return `tripcanvas.${name}`;
}

function createHocuspocusProvider(options: ProviderOptions): ProviderLike {
  return new HocuspocusProvider(options);
}

function createIndexeddb(name: string, doc: Y.Doc): LocalStoreLike | null {
  return typeof indexedDB === "undefined"
    ? null
    : new IndexeddbPersistence(name, doc);
}

/** 여행 문서에 잇는다. 여행 화면이 열려 있는 동안 연결한다. */
export function connectTrip({
  tripId,
  ...options
}: ConnectOptions): TrackedConnection {
  return connectDocument({ ...options, name: tripDocumentName(tripId) });
}

/**
 * 핀 페이지 문서에 잇는다(결정 0028). 페이지를 열 때 연결하고 닫으면 destroy()로 끊는다.
 * 여행 문서와 같은 토큰을 쓴다. 이름은 `pageDocumentName`으로 짓는다.
 */
export function connectPage(options: DocumentConnectOptions): TripConnection {
  return connectDocument(options);
}

/** 문서 하나를 실시간 서버와 이 기기의 IndexedDB에 잇는다. */
export function connectDocument({
  name,
  token,
  url,
  persistLocally,
  waitForLocal = false,
  createProvider = createHocuspocusProvider,
  createLocalStore = createIndexeddb,
  prepare,
}: DocumentConnectOptions): TrackedConnection {
  const doc = new Y.Doc();
  prepare?.(doc);
  const listeners = new Set<(state: ConnectionState) => void>();
  const unsentListeners = new Set<() => void>();
  const noticeListeners = new Set<(notice: ServerNotice) => void>();
  // 아직 한 번도 맞추지 않았다. 기기 저장본에 안 보낸 변경이 있을 수 있다.
  let unsent = true;
  let state = INITIAL_CONNECTION_STATE;
  let destroyed = false;
  let retryAttempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let localTimer: ReturnType<typeof setTimeout> | null = null;
  /** 기기 저장본을 기다리는 동안에는 null이다 */
  let provider: ProviderLike | null = null;
  // 소켓이 새로 연결될 때마다 센다. 그 사이 다시 연결됐으면 공급자가 스스로 인증하므로 예약한 재시도를 건너뛴다.
  let socketGeneration = 0;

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
  const local = persistLocally
    ? createLocalStore(documentDatabaseName(name), doc)
    : null;
  void local?.whenSynced.then(() => update({ localLoaded: true }));

  const scheduleRetry = () => {
    if (retryTimer !== null || destroyed) {
      return;
    }
    const generation = socketGeneration;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!destroyed && generation === socketGeneration) {
        void provider?.authenticate();
      }
    }, retryDelay(retryAttempt));
    retryAttempt += 1;
  };

  const open = () => {
    if (destroyed || provider !== null) {
      return;
    }
    if (localTimer !== null) {
      clearTimeout(localTimer);
      localTimer = null;
    }
    provider = createProvider({
      url,
      name,
      document: doc,
      token,
      onStatus: ({ status }) => {
        if (state.status === "rejected") {
          return;
        }
        if (status === WebSocketStatus.Connected) {
          socketGeneration += 1;
          update({ status: provider?.isSynced ? "synced" : "connected" });
        } else if (status === WebSocketStatus.Disconnected) {
          update({ status: "disconnected" });
        } else if (state.status !== "disconnected") {
          // 끊긴 뒤 다시 잇는 시도는 끊김으로 둔다. 시도마다 화면의 끊김 알림이 깜빡이지 않게 한다.
          update({ status: "connecting" });
        }
      },
      onAuthenticated: ({ scope }) => {
        const readOnly = scope === "readonly";
        // 다시 시도해서 들어왔다. 이미 맞춘 문서면 synced 알림이 다시 오지 않으므로 여기서 상태를 바꾼다.
        if (state.status === "unavailable" || state.status === "disconnected") {
          update({
            readOnly,
            status: provider?.isSynced ? "synced" : "connected",
          });
        } else {
          update({ readOnly });
        }
      },
      onAuthenticationFailed: ({ reason }) => {
        if (state.status === "rejected") {
          return;
        }
        if (reason === TOKEN_REJECTED_REASON) {
          update({ status: "rejected" });
          return;
        }
        // DB가 잠깐 멈춘 것처럼 토큰과 상관없는 실패다. 토큰을 지우지 않고 다시 연다.
        update({ status: "unavailable" });
        scheduleRetry();
      },
      onSynced: ({ state: synced }) => {
        if (synced && state.status !== "rejected") {
          retryAttempt = 0;
          update({ status: "synced" });
        }
      },
      onUnsyncedChanges: ({ number }) => {
        const next = number > 0;
        if (next === unsent || destroyed) {
          return;
        }
        unsent = next;
        for (const listener of unsentListeners) {
          listener();
        }
      },
      onClose: () => {
        if (state.status === "rejected" || state.status === "unavailable") {
          return;
        }
        // 서버가 이 문서의 연결만 닫으면 상태 알림이 오지 않는다. 직접 끊김으로 바꾸고 다시 연다.
        update({ status: "disconnected" });
        scheduleRetry();
      },
      onStateless: ({ payload }) => {
        const notice = parseServerNotice(payload);
        if (notice === null || destroyed) {
          return;
        }
        for (const listener of noticeListeners) {
          listener(notice);
        }
      },
    });
  };

  if (waitForLocal && local !== null) {
    localTimer = setTimeout(open, LOCAL_WAIT_MS);
    void local.whenSynced.then(open);
  } else {
    open();
  }

  return {
    doc,
    get awareness() {
      return provider?.awareness ?? null;
    },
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
    reconnect() {
      if (destroyed || state.status === "rejected") {
        return;
      }
      // 소켓은 열려 있고 문서만 닫혔다. 예약한 재시도를 지금 한다.
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
        void provider?.authenticate();
      }
      // 소켓이 끊겼으면 공급자의 기다림을 끊고 바로 연다. 열려 있으면 아무것도 안 한다.
      void provider?.connect();
    },
    destroy() {
      destroyed = true;
      listeners.clear();
      unsentListeners.clear();
      noticeListeners.clear();
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (localTimer !== null) {
        clearTimeout(localTimer);
        localTimer = null;
      }
      provider?.destroy();
      void local?.destroy();
      doc.destroy();
    },
  };
}
