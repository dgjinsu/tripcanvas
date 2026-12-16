import { useEffect, useSyncExternalStore } from "react";
import { legKey, type TravelLeg } from "../trip/travelTime";
import type { TravelTimes, TravelTimeStore } from "./travelTimeStore";

/**
 * 이동 시간 저장소를 구독한다. 부르지는 않는다.
 * 순서가 바뀌거나 화면을 떠나 `legs`에서 빠진 구간은 줄에서 뺀다. 없어진 구간에 하루 한도를 쓰지 않는다.
 */
export function useTravelTimes(
  store: TravelTimeStore,
  legs: readonly TravelLeg[],
): TravelTimes {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  // 남이 핀을 끄는 동안 화면이 자주 다시 그려진다. 좌표 객체가 아니라 글로 견준다.
  const keys = legs.map(legKey).join("\n");
  useEffect(() => store.keepWaiting(new Set(keys.split("\n"))), [store, keys]);
  useEffect(() => () => store.keepWaiting(new Set()), [store]);
  return state;
}
