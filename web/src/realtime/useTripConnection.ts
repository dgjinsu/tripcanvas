import { useEffect, useEffectEvent, useState } from "react";
import { realtimeUrl } from "../trip/links";
import {
  connectTrip,
  INITIAL_CONNECTION_STATE,
  type ConnectionState,
} from "./tripConnection";

/**
 * 여행 문서에 연결하고 연결 상태를 돌려준다. 화면을 떠나면 연결을 닫는다.
 * 토큰이 바뀌면 부르는 쪽이 `key`로 컴포넌트를 새로 만들어 상태를 처음부터 센다.
 * `persistLocally`는 편집 권한일 때만 true로 준다.
 */
export function useTripConnection(
  tripId: string,
  token: string,
  persistLocally: boolean,
  onRejected: () => void,
): ConnectionState {
  const [state, setState] = useState(INITIAL_CONNECTION_STATE);
  const handleRejected = useEffectEvent(onRejected);

  useEffect(() => {
    const connection = connectTrip({
      tripId,
      token,
      url: realtimeUrl(window.location),
      persistLocally,
    });
    const unsubscribe = connection.subscribe((next) => {
      setState(next);
      if (next.status === "rejected") {
        handleRejected();
      }
    });
    return () => {
      unsubscribe();
      connection.destroy();
    };
  }, [tripId, token, persistLocally]);

  return state;
}
