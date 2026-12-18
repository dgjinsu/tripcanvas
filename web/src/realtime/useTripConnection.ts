import { useEffect, useEffectEvent, useState } from "react";
import type * as Y from "yjs";
import { realtimeUrl } from "../trip/links";
import {
  connectTrip,
  INITIAL_CONNECTION_STATE,
  type ConnectionState,
  type TrackedConnection,
} from "./tripConnection";

export interface TripConnectionHandle {
  state: ConnectionState;
  /** 여행 문서와 접속 상태. 연결을 만들기 전과 닫은 뒤에는 null이다. */
  connection: TrackedConnection | null;
}

/**
 * 여행 문서에 연결하고 연결 상태와 연결 객체를 돌려준다. 화면을 떠나면 연결을 닫는다.
 * 토큰이 바뀌면 부르는 쪽이 `key`로 컴포넌트를 새로 만들어 상태를 처음부터 센다.
 * `persistLocally`는 편집 권한일 때만 true로 준다.
 * `waitForLocal`은 서버가 내 변경을 받았는지 알아야 하는 화면(공유받기)만 true로 준다.
 * `prepare`는 문서를 만들자마자, 기기 저장본과 서버보다 먼저 부른다. 여행 화면은 둔 복사본을 넣는다(결정 0079).
 */
export function useTripConnection(
  tripId: string,
  token: string,
  persistLocally: boolean,
  onRejected: () => void,
  waitForLocal = false,
  prepare?: (doc: Y.Doc) => void,
): TripConnectionHandle {
  const [handle, setHandle] = useState<TripConnectionHandle>({
    state: INITIAL_CONNECTION_STATE,
    connection: null,
  });
  const handleRejected = useEffectEvent(onRejected);
  const prepareDoc = useEffectEvent((doc: Y.Doc) => prepare?.(doc));

  useEffect(() => {
    const connection = connectTrip({
      tripId,
      token,
      url: realtimeUrl(window.location),
      persistLocally,
      ...(waitForLocal ? { waitForLocal } : {}),
      prepare: (doc) => prepareDoc(doc),
    });
    let active = true;
    const publish = (state: ConnectionState) => {
      if (active) {
        setHandle({ state, connection });
      }
    };
    const unsubscribe = connection.subscribe((next) => {
      publish(next);
      if (next.status === "rejected") {
        handleRejected();
      }
    });
    // 연결 객체를 화면에 넘긴다. 렌더 중이 아니라 다음 차례에 넘겨 effect 안에서 바로 setState하지 않는다.
    queueMicrotask(() => publish(connection.getState()));
    return () => {
      active = false;
      unsubscribe();
      connection.destroy();
      setHandle({ state: INITIAL_CONNECTION_STATE, connection: null });
    };
  }, [tripId, token, persistLocally, waitForLocal]);

  return handle;
}
