// 따라가기(결정 0048). 남의 지도를 따라 내 지도를 옮기고, 나를 따라오는 사람에게 내 지도를 보낸다.
// React를 쓰지 않는다. 화면은 subscribe와 getSnapshot으로 구독한다.
import { setViewFor } from "../map/centerFor";
import type { FitPadding, LatLng, MapView } from "../map/mapView";
import {
  parsePresence,
  setPresenceField,
  type AwarenessChanges,
  type AwarenessLike,
  type PresenceParticipant,
  type PresenceView,
} from "./awareness";
import {
  followersOf,
  followsBackTo,
  hasFollower,
  leaderFollowing,
  pickDevice,
  samePresenceView,
  shouldYield,
} from "./followView";
import { createMapGlide, type MapGlide } from "./mapGlide";
import { createViewTracker, type ViewTracker } from "./viewTracker";

/**
 * 손을 뗀 뒤 이만큼 기다렸다가 미뤄 둔 지도를 적용한다(ms).
 * 손을 떼는 순간 지도가 움직이면 끌던 핀과 우클릭한 자리가 다른 곳으로 써진다.
 */
export const RELEASE_DELAY_MS = 150;

/**
 * 고리가 이만큼 남아 있으면 멈춘다(ms). 보통은 한 사람이 바로 멈춰 이 시간까지 가지 않는다.
 * 다시 연결하는 동안 남의 상태를 몰라 고리를 놓친 때를 위한 것이다.
 */
export const LOOP_LIMIT_MS = 2000;

/** 스스로 멈추지 않았는데 멈춘 까닭 */
export type FollowStop =
  /** 상대 기기가 나갔거나 연결이 끊겼다 */
  | "gone"
  /** 상대가 나를 따라오기 시작했다 */
  | "mutual";

export interface FollowState {
  /** 내가 따라가는 사람 */
  leader: PresenceParticipant | null;
  /** 나를 따라오는 사람 */
  followers: readonly PresenceParticipant[];
  /** 저절로 멈췄으면 누구를 따라가다 왜 멈췄는지 */
  stopped: { nickname: string; reason: FollowStop } | null;
}

/** 이 화면이 아는 핀의 위치. 카카오 핀은 이 화면이 직접 찾은 값이다 */
export interface KnownPins {
  /** 아직 못 찾았거나 없는 핀이면 null */
  positionOf(pinId: string): LatLng | null;
  positions(): readonly LatLng[];
  /** 핀을 다 찾았다. 그 전에는 핀이 모두 보이게 맞추지 않는다 */
  settled(): boolean;
}

/** 앱이 지도를 옮기는 함수. 지도를 바로 부르지 않고 이것을 쓴다 */
export interface MapMoves {
  /** 여행을 열 때 핀이 모두 보이게 맞춘다. 남을 따라 지도를 옮긴 뒤에는 하지 않는다 */
  fitFirst: (positions: readonly LatLng[], padding?: FitPadding) => void;
  /** 여행을 열 때 고른 Day의 핀이 보이게 맞춘다. 모두 맞춘 것이 아니라서 남에게 보내지 않는다 */
  fitFirstDay: (positions: readonly LatLng[], padding?: FitPadding) => void;
  /** 여행을 열 때 여행 지역을 보여 준다. 남을 따라 지도를 옮긴 뒤에는 하지 않는다 */
  showRegion: (position: LatLng, level: number) => void;
  /** 핀이 모두 보이게 맞춘다 */
  toAll: (positions: readonly LatLng[], padding?: FitPadding) => void;
  /** 고른 Day나 묶음(결정 0074)의 핀이 보이게 맞춘다. 맞춘 자리는 남에게 보내지 않는다 */
  toDay: (positions: readonly LatLng[], padding?: FitPadding) => void;
  /** 핀이 아닌 카카오 장소로 옮긴다 */
  toPlace: (position: LatLng, level: number, padding?: FitPadding) => void;
  /** padding이 있으면 그만큼 비우고 남은 자리의 가운데에 핀을 둔다 */
  toPin: (
    pinId: string,
    position: LatLng,
    level?: number,
    padding?: FitPadding,
  ) => void;
  /** 남의 커서가 있는 곳으로 옮긴다 */
  toCursor: (position: LatLng) => void;
}

export interface FollowSession {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => FollowState;
  /** 지도가 준비되면 잇는다. 떼는 함수를 돌려준다 */
  attach(map: MapView): () => void;
  /** 핀이나 찾은 위치가 바뀌었다. 기다리던 핀이 있으면 그리로 옮긴다 */
  setPins(pins: KnownPins): void;
  /** 남을 따라 핀으로 옮길 때 내 화면에서 비울 자리. 지도 높이를 넘긴다. 부르는 것만으로는 옮기지 않는다 */
  setPinPadding(padding: ((height: number) => FitPadding) | null): void;
  /** 이 사람의 지도를 따라간다. 접속해 있지 않으면 아무 일도 없다 */
  start(participantId: string): void;
  stop(): void;
  /** 저절로 멈췄다는 안내를 닫는다 */
  clearStopped(): void;
  /**
   * 지도를 누르던 손을 다 떼고 RELEASE_DELAY_MS 뒤에 한 번 부른다. 누르는 동안에는 지도를 옮기지 않으려고 쓴다.
   * 마지막에 맡긴 것만 부른다. 그 전에 사람이 지도를 움직이면 부르지 않는다
   */
  afterRelease: (run: () => void) => void;
  readonly move: MapMoves;
}

const NO_PINS: KnownPins = {
  positionOf: () => null,
  positions: () => [],
  settled: () => false,
};

export function createFollowSession(options: {
  awareness: AwarenessLike | null;
  /** 핀이 모두 보이게 맞출 때의 여백(px) */
  fitPadding: number;
  /** createViewTracker의 onAppMove와 같다 */
  onAppMove?: () => void;
}): FollowSession {
  const { awareness, fitPadding, onAppMove } = options;
  const listeners = new Set<() => void>();
  let state: FollowState = { leader: null, followers: [], stopped: null };
  let map: MapView | null = null;
  let tracker: ViewTracker | null = null;
  let glide: MapGlide | null = null;
  let pins = NO_PINS;
  let pinPadding: ((height: number) => FitPadding) | null = null;

  let leaderId: number | null = null;
  /** 전에 본 leader의 following과 view */
  let leaderFollows: number | null = null;
  let leaderView: PresenceView | null = null;
  /** 아직 지도에 적용하지 못한 값 */
  let pending: PresenceView | null = null;
  /** 남을 따라 지도를 옮긴 적이 있다 */
  let everFollowed = false;
  let loopTimer: ReturnType<typeof setTimeout> | null = null;

  /** 내 화면에 커서가 도착한 차례 */
  const cursorOrder = new Map<number, number>();
  const cursorKeys = new Map<number, string>();
  let cursorCount = 0;

  /** 지도를 누르고 있는 포인터. 손가락 하나를 떼도 남은 손가락이 있으면 누르는 중이다 */
  const pressed = new Set<number>();
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  /** 손을 뗀 뒤에 부를 것 */
  let released: (() => void) | null = null;

  const setState = (patch: Partial<FollowState>) => {
    const next = { ...state, ...patch };
    if (JSON.stringify(next) !== JSON.stringify(state)) {
      state = next;
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };

  const presenceOf = (clientId: number) =>
    parsePresence(awareness?.getStates().get(clientId));

  /** 미뤄 둔 값을 지도에 적용한다. 누르는 중이거나 위치를 모르면 그대로 둔다 */
  const apply = () => {
    if (
      !map ||
      !tracker ||
      !glide ||
      !pending ||
      pressed.size > 0 ||
      releaseTimer !== null
    ) {
      return;
    }
    const view = pending;
    const target = map;
    const smooth = glide;
    const moved = () => {
      pending = null;
      everFollowed = true;
    };
    if (view.kind === "free") {
      const center = { lat: view.lat, lng: view.lng };
      tracker.relay(view, (open) => {
        moved();
        if (open) {
          smooth.to(center, view.level);
        } else {
          smooth.cancel();
          target.setView(center, view.level);
        }
      });
      return;
    }
    smooth.cancel();
    if (view.kind === "pin") {
      const position = pins.positionOf(view.pinId);
      // 못 찾은 핀이면 그대로 있는다. 나중에 찾으면 그때 옮긴다.
      tracker.relay(
        view,
        position &&
          (() => {
            moved();
            // 상대가 비운 자리는 모른다. 내 화면에서 덮인 만큼 비켜 핀이 보이게 한다.
            setViewFor(
              target,
              position,
              view.level,
              pinPadding?.(target.container.clientHeight),
            );
          }),
        position ?? undefined,
      );
      return;
    }
    const positions = pins.positions();
    // 일부만 찾았을 때 맞추면 나머지 핀이 화면 밖에 남는다.
    const ready = positions.length > 0 && pins.settled();
    tracker.relay(
      view,
      ready
        ? () => {
            moved();
            target.fitBounds(positions, fitPadding);
          }
        : null,
    );
  };

  const waitRelease = () => {
    releaseTimer = setTimeout(() => {
      releaseTimer = null;
      apply();
      const run = released;
      released = null;
      run?.();
    }, RELEASE_DELAY_MS);
  };

  const readLeaderView = () => {
    if (leaderId === null) {
      return;
    }
    const view = presenceOf(leaderId).view;
    if (!samePresenceView(view, leaderView)) {
      leaderView = view;
      pending = view;
      apply();
    }
  };

  /** 나까지 이어진 고리가 남아 있으면 시간을 잰다. 고리가 없으면 그만둔다 */
  const watchLoop = () => {
    const looped =
      awareness !== null &&
      leaderId !== null &&
      followsBackTo(awareness.getStates(), leaderId, awareness.clientID);
    if (!looped && loopTimer !== null) {
      clearTimeout(loopTimer);
      loopTimer = null;
    } else if (looped && loopTimer === null) {
      loopTimer = setTimeout(() => {
        loopTimer = null;
        end("mutual");
      }, LOOP_LIMIT_MS);
    }
  };

  const end = (reason: FollowStop | null) => {
    if (leaderId === null) {
      return;
    }
    const nickname = state.leader?.nickname ?? "";
    leaderId = null;
    leaderView = null;
    leaderFollows = null;
    pending = null;
    glide?.cancel();
    watchLoop();
    tracker?.endRelay();
    setState({
      leader: null,
      stopped: reason === null ? null : { nickname, reason },
    });
    if (awareness) {
      setPresenceField(awareness, "following", null);
    }
  };

  const noteCursors = (clientIds: Iterable<number>) => {
    for (const clientId of clientIds) {
      const { cursor, following } = presenceOf(clientId);
      if (!cursor) {
        continue;
      }
      const key = JSON.stringify(cursor);
      if (cursorKeys.get(clientId) !== key) {
        cursorKeys.set(clientId, key);
        // 남을 따라가는 기기는 포인터가 멈춰 있어도 지도가 움직여 커서를 다시 보낸다.
        if (following === null) {
          cursorOrder.set(clientId, (cursorCount += 1));
        }
      }
    }
  };

  const readFollowers = () => {
    if (!awareness) {
      return;
    }
    const states = awareness.getStates();
    setState({ followers: followersOf(states, awareness.clientID) });
    tracker?.setActive(hasFollower(states, awareness.clientID));
  };

  const onChange = ({ added, updated, removed }: AwarenessChanges) => {
    if (!awareness) {
      return;
    }
    noteCursors([...added, ...updated]);
    for (const clientId of removed) {
      cursorKeys.delete(clientId);
      cursorOrder.delete(clientId);
    }
    if (leaderId !== null) {
      const states = awareness.getStates();
      if (!states.has(leaderId)) {
        end("gone");
      } else if (
        shouldYield({
          states,
          myClientId: awareness.clientID,
          leaderId,
          before: leaderFollows,
        })
      ) {
        end("mutual");
      } else {
        leaderFollows = leaderFollowing(states, leaderId);
        watchLoop();
        readLeaderView();
      }
    }
    readFollowers();
  };

  /** 앱이 사람의 누르기로 지도를 옮긴다. 따라가던 중이면 멈춘다 */
  const byMe = (run: (tracker: ViewTracker) => void) => {
    end(null);
    if (tracker) {
      run(tracker);
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,

    attach(next) {
      map = next;
      tracker = createViewTracker({
        map: next,
        ...(onAppMove ? { onAppMove } : {}),
        send: (view) => {
          if (awareness) {
            setPresenceField(awareness, "view", view);
          }
        },
      });
      glide = createMapGlide(next);
      const offUser = next.onUserMove(() => {
        released = null;
        end(null);
      });

      // 핀과 지도를 누르는 동안은 지도를 옮기지 않는다. 핀이 이벤트를 멈추므로 캡처 단계에서 받는다.
      const onDown = (event: PointerEvent) => {
        pressed.add(event.pointerId);
        if (glide?.cancel()) {
          // 옮기던 지도를 멈추고, 손을 뗀 뒤 마지막 값으로 마저 옮긴다.
          pending ??= leaderView;
        }
        if (releaseTimer !== null) {
          clearTimeout(releaseTimer);
          releaseTimer = null;
        }
      };
      const onUp = (event: PointerEvent) => {
        if (!pressed.delete(event.pointerId) || pressed.size > 0) {
          return;
        }
        waitRelease();
      };
      // 창 밖에서 손을 떼면 pointerup이 오지 않는다. 누르지 않은 채 움직이면 뗀 것으로 본다.
      const onMove = (event: PointerEvent) => {
        if (event.buttons === 0) {
          onUp(event);
        }
      };
      next.container.addEventListener("pointerdown", onDown, true);
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);

      if (awareness) {
        noteCursors(awareness.getStates().keys());
        awareness.on("change", onChange);
        readFollowers();
      }

      return () => {
        awareness?.off("change", onChange);
        end(null);
        offUser();
        tracker?.stop();
        tracker = null;
        glide = null;
        map = null;
        next.container.removeEventListener("pointerdown", onDown, true);
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onUp, true);
        if (releaseTimer !== null) {
          clearTimeout(releaseTimer);
          releaseTimer = null;
        }
        released = null;
        pressed.clear();
        setState({ followers: [] });
      };
    },

    setPins(next) {
      pins = next;
      apply();
    },

    setPinPadding(next) {
      pinPadding = next;
    },

    start(participantId) {
      if (!awareness || !tracker) {
        return;
      }
      const states = awareness.getStates();
      const picked = pickDevice(
        states,
        participantId,
        awareness.clientID,
        cursorOrder,
      );
      const participant =
        picked === null ? null : presenceOf(picked).participant;
      if (picked === null || !participant || picked === leaderId) {
        return;
      }
      leaderId = picked;
      // 이미 나를 따라오고 있던 것은 새로 시작한 것이 아니다. 상대가 멈춘다.
      leaderFollows = leaderFollowing(states, picked);
      leaderView = null;
      pending = null;
      glide?.cancel();
      setState({ leader: participant, stopped: null });
      setPresenceField(awareness, "following", picked);
      watchLoop();
      readLeaderView();
    },

    stop: () => end(null),

    clearStopped: () => setState({ stopped: null }),

    afterRelease(run) {
      if (!map) {
        return;
      }
      released = run;
      if (pressed.size === 0 && releaseTimer === null) {
        waitRelease();
      }
    },

    move: {
      fitFirst(positions, padding) {
        if (!everFollowed) {
          tracker?.fit(positions, padding ?? fitPadding);
        }
      },
      fitFirstDay(positions, padding) {
        if (!everFollowed) {
          tracker?.fitPart(positions, padding ?? fitPadding);
        }
      },
      showRegion(position, level) {
        if (!everFollowed) {
          tracker?.toPlace(position, level);
        }
      },
      toAll: (positions, padding) =>
        byMe((to) => to.fit(positions, padding ?? fitPadding)),
      toDay: (positions, padding) =>
        byMe((to) => to.fitPart(positions, padding ?? fitPadding)),
      toPlace: (position, level, padding) =>
        byMe((to) => to.toPlace(position, level, padding)),
      toPin: (pinId, position, level, padding) =>
        byMe((to) => to.toPin(pinId, position, level, padding)),
      toCursor: (position) => byMe((to) => to.toPoint(position)),
    },
  };
}
