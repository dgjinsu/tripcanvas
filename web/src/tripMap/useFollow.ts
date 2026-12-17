import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Pin } from "../collab/pins";
import type { FitPadding, MapView } from "../map/mapView";
import type { AwarenessLike } from "../presence/awareness";
import {
  createFollowSession,
  type FollowState,
  type MapMoves,
} from "../presence/followSession";
import { drawablePositions, placesSettled, type PlaceLookup } from "./pinViews";
import { isTextTarget } from "./undoKeys";

/** 저절로 멈췄다는 안내를 보여 주는 시간 */
const STOPPED_NOTE_MS = 5000;

export interface Follow {
  state: FollowState;
  /** 앱이 지도를 옮길 때 쓴다. 렌더마다 같은 값이다 */
  move: MapMoves;
  /** 이 사람을 따라간다. 이미 따라가는 중이면 멈춘다 */
  toggle: (participantId: string) => void;
  stop: () => void;
  /** 지도를 누르던 손을 뗀 뒤에 한 번 부른다(createFollowSession). 렌더마다 같은 값이다 */
  afterRelease: (run: () => void) => void;
}

/** 따라가기를 여행 지도 화면에 잇는다(결정 0048). 화면 하나에 하나만 쓴다 */
export function useFollow({
  map,
  awareness,
  pins,
  places,
  fitPadding,
  pinPadding,
  mapHidden,
  onStart,
  onAppMove,
}: {
  map: MapView | null;
  awareness: AwarenessLike | null;
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  fitPadding: number;
  /** 남을 따라 핀으로 옮길 때 비울 자리. 렌더마다 같은 함수여야 한다. 없으면 가운데에 둔다 */
  pinPadding: ((height: number) => FitPadding) | null;
  /** 지도를 덮는 화면(보드)이 열렸다. 따라가기를 멈춘다 */
  mapHidden: boolean;
  /**
   * 따라가기를 시작하기 전에 부른다. 지도가 보이게 한다.
   * 그 뒤의 화면에 맞는 pinPadding을 돌려준다. 다시 그리기 전에 지도를 옮길 수 있어서다
   */
  onStart: () => ((height: number) => FitPadding) | null;
  /** createViewTracker의 onAppMove와 같다. 처음 받은 함수만 쓴다 */
  onAppMove: () => void;
}): Follow {
  const [session] = useState(() =>
    createFollowSession({ awareness, fitPadding, onAppMove }),
  );
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot);

  // setPins가 바로 지도를 옮길 수 있어 먼저 넣는다.
  useEffect(() => session.setPinPadding(pinPadding), [session, pinPadding]);
  useEffect(
    () =>
      session.setPins({
        positionOf: (pinId) =>
          drawablePositions(
            pins.filter((pin) => pin.id === pinId),
            places,
          )[0] ?? null,
        positions: () => drawablePositions(pins, places),
        settled: () => placesSettled(pins, places),
      }),
    [session, pins, places],
  );
  useEffect(() => (map ? session.attach(map) : undefined), [session, map]);
  useEffect(() => {
    if (mapHidden) {
      session.stop();
    }
  }, [session, mapHidden]);

  const following = state.leader !== null;
  useEffect(() => {
    if (!following) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isTextTarget(event.target)) {
        session.stop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, following]);

  const { stopped } = state;
  useEffect(() => {
    if (stopped === null) {
      return;
    }
    const timer = setTimeout(() => session.clearStopped(), STOPPED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [session, stopped]);

  const stop = useCallback(() => session.stop(), [session]);
  const toggle = (participantId: string) => {
    if (state.leader?.id === participantId) {
      session.stop();
      return;
    }
    session.setPinPadding(onStart());
    session.start(participantId);
  };
  return {
    state,
    move: session.move,
    toggle,
    stop,
    afterRelease: session.afterRelease,
  };
}
