import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { MapView } from "../map/mapView";
import {
  setPresenceField,
  type AwarenessLike,
  type PresentPerson,
} from "./awareness";
import { createPeopleStore } from "./peopleStore";
import { startLocalCursor, startViewportSender } from "./senders";

/** 접속 중인 사람. 참여자 id로 묶었고 나를 맨 앞에 둔다 */
export function usePresentPeople(awareness: AwarenessLike): PresentPerson[] {
  const store = useMemo(() => createPeopleStore(awareness), [awareness]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

/**
 * 내 커서와 보는 영역을 접속 상태로 보낸다. 지도나 접속 상태가 없으면 아무것도 하지 않는다.
 * 참여자(participant)는 연결할 때 따로 보낸다.
 */
export function useMapPresence(
  map: MapView | null,
  awareness: AwarenessLike | null,
): void {
  useEffect(() => {
    if (!map || !awareness) {
      return;
    }
    const stopCursor = startLocalCursor({
      map,
      send: (cursor) => setPresenceField(awareness, "cursor", cursor),
    });
    const stopViewport = startViewportSender({
      map,
      send: (viewport) => setPresenceField(awareness, "viewport", viewport),
    });
    return () => {
      stopCursor();
      stopViewport();
    };
  }, [map, awareness]);
}
