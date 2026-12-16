// 따라가기의 판단(결정 0048). 접속 상태만 보고 답하는 순수 함수다.
import type { LatLng, MapViewState } from "../map/mapView";
import {
  listDevices,
  parseFollowing,
  type PresenceParticipant,
  type PresenceView,
} from "./awareness";

type States = ReadonlyMap<number, unknown>;

function followingOf(states: States, clientId: number): number | null {
  const state = states.get(clientId);
  return typeof state === "object" && state !== null
    ? parseFollowing((state as Record<string, unknown>).following)
    : null;
}

/**
 * 참여자의 기기 가운데 따라갈 기기. 커서가 가장 나중에 움직인 기기를 고른다.
 * `cursorOrder`는 내 화면에 커서가 도착한 차례다. 보낸 시각은 기기 시계라서 쓰지 않는다(결정 0018).
 * 커서를 움직인 기기가 없으면 clientId가 가장 작은 기기다. 접속해 있지 않으면 null이다.
 */
export function pickDevice(
  states: States,
  participantId: string,
  myClientId: number,
  cursorOrder: ReadonlyMap<number, number>,
): number | null {
  let picked: number | null = null;
  let best = -Infinity;
  // clientId 순이라 차례가 같으면 작은 쪽이 남는다.
  for (const { clientId, presence } of listDevices(states)) {
    if (clientId === myClientId || presence.participant?.id !== participantId) {
      continue;
    }
    const order = cursorOrder.get(clientId) ?? -1;
    if (order > best) {
      picked = clientId;
      best = order;
    }
  }
  return picked;
}

/** `from`이 따라가는 기기를 차례로 따라가면 `target`이 나오는가. 고리가 있어도 끝난다 */
export function followsBackTo(
  states: States,
  from: number,
  target: number,
): boolean {
  const seen = new Set<number>();
  let current: number | null = from;
  while (current !== null && !seen.has(current)) {
    if (current === target) {
      return true;
    }
    seen.add(current);
    current = followingOf(states, current);
  }
  return false;
}

/** 나를 따라오는 기기가 있는가 */
export function hasFollower(states: States, myClientId: number): boolean {
  return [...states.keys()].some(
    (clientId) =>
      clientId !== myClientId && followingOf(states, clientId) === myClientId,
  );
}

/** 나를 따라오는 사람. 참여자 id로 묶는다. 참여자를 모르는 기기는 이름을 몰라 뺀다 */
export function followersOf(
  states: States,
  myClientId: number,
): PresenceParticipant[] {
  const people = new Map<string, PresenceParticipant>();
  for (const { clientId, presence } of listDevices(states)) {
    const { participant, following } = presence;
    if (
      clientId !== myClientId &&
      following === myClientId &&
      participant &&
      !people.has(participant.id)
    ) {
      people.set(participant.id, participant);
    }
  }
  return [...people.values()];
}

/**
 * 따라가던 기기가 새로 따라가기 시작해 고리가 됐는가. 나중에 시작한 쪽을 남기고 내가 멈춘다.
 * 다시 연결하는 동안 누군가의 상태를 모르면 놓칠 수 있다. 그 고리는 followSession이 시간으로 끊는다.
 */
export function shouldYield(options: {
  states: States;
  myClientId: number;
  leaderId: number;
  /** 전에 본 leader의 following */
  before: number | null;
}): boolean {
  const { states, myClientId, leaderId, before } = options;
  const now = followingOf(states, leaderId);
  return (
    now !== null &&
    now !== before &&
    followsBackTo(states, leaderId, myClientId)
  );
}

export function leaderFollowing(
  states: States,
  leaderId: number,
): number | null {
  return followingOf(states, leaderId);
}

export function samePresenceView(
  a: PresenceView | null,
  b: PresenceView | null,
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * 지도가 왜 지금 자리에 있는가. 보낼 값은 지도 가운데가 아니라 이것으로 정한다(결정 0048).
 * 지도 가운데를 읽어 보내는 것은 `dragged`뿐이다. 나머지는 가운데가 카카오 좌표일 수 있다.
 */
export type ViewOrigin =
  /** 사람이 끌어서 정했다 */
  | { kind: "dragged" }
  /** 사람이 정한 자리로 옮겼다. 남의 커서나 남이 끌어 정한 가운데다 */
  | { kind: "point"; position: LatLng }
  | { kind: "pin"; pinId: string }
  | { kind: "fit" }
  /** 남을 따라가는 중이다. 받은 값을 그대로 보낸다 */
  | { kind: "relay"; view: PresenceView }
  /** 핀이 아닌 카카오 장소로 옮겼다. 앞서 보내던 값에 머문다 */
  | { kind: "held"; last: PresenceView | null };

/** 접속 상태로 보낼 값. 보낼 것이 없으면 null이다 */
export function viewToSend(
  origin: ViewOrigin,
  current: MapViewState,
): PresenceView | null {
  const { center, level } = current;
  switch (origin.kind) {
    case "dragged":
      return { kind: "free", lat: center.lat, lng: center.lng, level };
    case "point": {
      const { lat, lng } = origin.position;
      return { kind: "free", lat, lng, level };
    }
    case "pin":
      return { kind: "pin", pinId: origin.pinId, level };
    case "fit":
      return { kind: "fit" };
    case "relay":
      return origin.view;
    case "held":
      return origin.last;
  }
}

/**
 * 이때의 지도 가운데를 남이 알아도 되는가. 핀, 검색 결과, 맞추기로 옮긴 가운데에는 카카오 좌표가 들어 있다.
 */
export function isPublicCenter(origin: ViewOrigin): boolean {
  return (
    origin.kind === "dragged" ||
    origin.kind === "point" ||
    (origin.kind === "relay" && origin.view.kind === "free")
  );
}

/** 따라가기를 멈춘 뒤의 자리. 지도 가운데를 읽지 않고 받은 값에서 정한다 */
export function originAfterRelay(view: PresenceView): ViewOrigin {
  switch (view.kind) {
    case "free":
      return { kind: "point", position: { lat: view.lat, lng: view.lng } };
    case "pin":
      return { kind: "pin", pinId: view.pinId };
    case "fit":
      return { kind: "fit" };
  }
}
