import { useEffect, useState } from "react";
import { seedPage } from "../collab/pinPage";
import { realtimeUrl } from "../trip/links";
import {
  connectPage,
  INITIAL_CONNECTION_STATE,
  type ConnectionState,
  type TripConnection,
} from "./tripConnection";

export interface PageConnectionHandle {
  state: ConnectionState;
  /** 핀 페이지 문서와 접속 상태. 연결을 만들기 전과 닫은 뒤에는 null이다. */
  connection: TripConnection | null;
}

/**
 * 핀 페이지 문서 `page:{여행 id}:{핀 id}`에 연결한다(결정 0028). 페이지를 닫으면(화면에서 빠지면) 연결을 끊는다.
 * 여행 문서와 같은 토큰을 쓴다. 토큰을 거절당하면 `rejected`로 남는다. 토큰을 다시 받는 일은 여행 연결이 한다.
 * `persistLocally`는 편집 권한일 때만 true로 준다(결정 0015).
 */
export function usePageConnection(
  documentName: string,
  token: string,
  persistLocally: boolean,
): PageConnectionHandle {
  const [handle, setHandle] = useState<PageConnectionHandle>({
    state: INITIAL_CONNECTION_STATE,
    connection: null,
  });

  useEffect(() => {
    const connection = connectPage({
      name: documentName,
      token,
      url: realtimeUrl(window.location),
      persistLocally,
      // 편집기가 쓰기 전에 모든 기기가 같은 씨앗을 넣는다. 빈 페이지를 둘이 따로 처음 고쳐도 글이 사라지지 않는다.
      prepare: seedPage,
    });
    let active = true;
    const publish = (state: ConnectionState) => {
      if (active) {
        setHandle({ state, connection });
      }
    };
    const unsubscribe = connection.subscribe(publish);
    // effect 안에서 바로 setState하지 않고 다음 차례에 넘긴다(useTripConnection과 같다).
    queueMicrotask(() => publish(connection.getState()));
    return () => {
      active = false;
      unsubscribe();
      connection.destroy();
      setHandle({ state: INITIAL_CONNECTION_STATE, connection: null });
    };
  }, [documentName, token, persistLocally]);

  return handle;
}
