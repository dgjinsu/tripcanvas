import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { MAP_AREA_ATTRIBUTE, type MapView } from "../map/mapView";
import {
  setPresenceFields,
  type AwarenessLike,
  type PresentPerson,
} from "./awareness";
import { createPeopleStore, type PeopleStore } from "./peopleStore";
import {
  startLocalPointer,
  type LocalPointer,
  type MapPresence,
} from "./senders";

/** 접속 중인 사람. 참여자 id로 묶었고 나를 맨 앞에 둔다 */
export function usePresentPeople(awareness: AwarenessLike): PresentPerson[] {
  const store = useMemo(() => createPeopleStore(awareness), [awareness]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

const NO_PEOPLE: PresentPerson[] = [];
const NO_PEOPLE_STORE: PeopleStore = {
  subscribe: () => () => undefined,
  getSnapshot: () => NO_PEOPLE,
};

/** 지금 접속 중인 참여자 id. 접속 상태가 없으면 비어 있다 */
export function useOnlineIds(
  awareness: AwarenessLike | null,
): ReadonlySet<string> {
  const store = useMemo(
    () => (awareness ? createPeopleStore(awareness) : NO_PEOPLE_STORE),
    [awareness],
  );
  const people = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return useMemo(() => new Set(people.map((p) => p.id)), [people]);
}

/**
 * 내 커서를 접속 상태로 보낸다. 지도나 접속 상태가 없으면 아무것도 하지 않는다.
 * 핀을 끄는 동안의 위치와 커서 옆의 글은 돌려주는 값으로 보낸다. 커서와 같은 제한기를 거친다.
 * 참여자(participant)는 연결할 때 따로 보낸다.
 * 보는 지도(view)는 누가 나를 따라올 때만 followSession.ts가 보낸다(결정 0048).
 */
export function useMapPresence(
  map: MapView | null,
  awareness: AwarenessLike | null,
): MapPresence {
  const pointerRef = useRef<LocalPointer | null>(null);
  // 렌더마다 같은 값을 돌려준다. 지도나 접속 상태가 바뀌어도 그대로 쓸 수 있다.
  const [presence] = useState<MapPresence>(() => ({
    move: (pinId, latlng) => pointerRef.current?.move(pinId, latlng),
    end: () => pointerRef.current?.end(),
    rest: () => pointerRef.current?.rest(),
    say: (text) => pointerRef.current?.say(text),
    at: () => pointerRef.current?.at() ?? null,
  }));

  useEffect(() => {
    if (!map || !awareness) {
      return;
    }
    const pointer = startLocalPointer({
      map,
      // 가장자리 커서 이름표 위에서도 지도 위로 본다. MapCanvas 밖이면 지도 상자만 본다.
      area:
        map.container.closest<HTMLElement>(`[${MAP_AREA_ATTRIBUTE}]`) ??
        map.container,
      send: (fields) => setPresenceFields(awareness, fields),
    });
    pointerRef.current = pointer;
    return () => {
      pointer.stop();
      pointerRef.current = null;
    };
  }, [map, awareness]);

  return presence;
}
