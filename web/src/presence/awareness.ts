// 접속 상태(awareness)에 싣는 값의 모양과 읽기. 이름과 모양은 결정 0016의 '접속 상태'를 따른다.
// 문서에는 아무것도 쓰지 않는다. 받은 값은 다른 기기가 보낸 것이라 모양을 믿지 않고 하나씩 확인한다.
import { isLatLng, type LatLng } from "../map/mapView";
import { NICKNAME_MAX } from "../trip/tripForm";
import { parseChat } from "./chatText";

export interface PresenceParticipant {
  id: string;
  nickname: string;
  color: string;
}

/** 커서는 화면 픽셀이 아니라 위도·경도로 보낸다. t는 보낸 시각(밀리초)이다 */
export interface PresenceCursor {
  lat: number;
  lng: number;
  t: number;
}

/**
 * 내가 보는 지도(결정 0048). 누가 나를 따라올 때만 보낸다.
 * 카카오에서 받은 좌표를 담지 않는다. 핀으로 옮긴 지도는 좌표 대신 핀 id를 보내고, 받는 쪽이 자기가 찾은 위치로 옮긴다.
 */
export type PresenceView =
  /** 사람이 지도를 끌어 가운데를 정했다 */
  | { kind: "free"; lat: number; lng: number; level: number }
  /** 핀으로 옮겼다 */
  | { kind: "pin"; pinId: string; level: number }
  /** 핀이 모두 보이게 맞췄다 */
  | { kind: "fit" };

export interface PresenceDrag {
  pinId: string;
  lat: number;
  lng: number;
}

/** 보내는 값. 필드마다 따로 보낸다 */
export interface PresenceFields {
  participant: PresenceParticipant;
  cursor: PresenceCursor | null;
  view: PresenceView | null;
  /** 따라가는 기기의 clientId(결정 0048) */
  following: number | null;
  selection: string | null;
  drag: PresenceDrag | null;
  /** 커서 옆에 치는 글(결정 0056). 자리는 cursor가 정한다 */
  chat: string | null;
}

/** 받은 값. 없거나 모양이 틀린 필드는 null이다 */
export type Presence = {
  [K in keyof PresenceFields]: Exclude<PresenceFields[K], null> | null;
};

export interface AwarenessChanges {
  added: number[];
  updated: number[];
  removed: number[];
}

/**
 * 접속 상태에서 쓰는 것만 적은 인터페이스. y-protocols의 Awareness가 이 모양이다.
 * Hocuspocus 공급자의 provider.awareness를 그대로 넘기면 된다.
 */
export interface AwarenessLike {
  readonly clientID: number;
  getStates(): Map<number, Record<string, unknown>>;
  getLocalState(): Record<string, unknown> | null;
  setLocalState(state: Record<string, unknown> | null): void;
  setLocalStateField(field: string, value: unknown): void;
  on(
    event: "change",
    handler: (changes: AwarenessChanges, origin: unknown) => void,
  ): void;
  off(
    event: "change",
    handler: (changes: AwarenessChanges, origin: unknown) => void,
  ): void;
}

/** 필드 하나를 보낸다. 공급자의 setAwarenessField(이름, 값)과 같다 */
export function setPresenceField<K extends keyof PresenceFields>(
  awareness: Pick<AwarenessLike, "setLocalStateField">,
  field: K,
  value: PresenceFields[K],
): void {
  awareness.setLocalStateField(field, value);
}

/**
 * 필드 여러 개를 접속 상태 갱신 한 번으로 보낸다. 커서와 끄는 위치를 함께 보낼 때 쓴다.
 * y-protocols는 필드 하나를 바꿔도 상태 전체를 보낸다. 따로 보내면 보내는 횟수만 늘어난다.
 */
export function setPresenceFields(
  awareness: Pick<AwarenessLike, "getLocalState" | "setLocalState">,
  fields: Partial<PresenceFields>,
): void {
  const state = awareness.getLocalState();
  // 연결을 끊어 상태를 지운 뒤에는 보내지 않는다(setLocalStateField와 같다).
  if (state !== null) {
    awareness.setLocalState({ ...state, ...fields });
  }
}

/* ---------- 읽기 ---------- */

/** 참여자 색은 #RRGGBB만 받는다. 다른 값은 CSS로 바깥 주소를 부를 수 있다 */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

export function parseParticipant(value: unknown): PresenceParticipant | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, nickname, color } = value;
  if (
    !isNonEmptyString(id) ||
    typeof nickname !== "string" ||
    typeof color !== "string" ||
    !HEX_COLOR.test(color)
  ) {
    return null;
  }
  // API 서버가 막는 길이지만 접속 상태는 누구나 꾸밀 수 있다. 긴 이름이 커서 옆의 글처럼 지도를 덮지 않게 한다.
  const name = [...nickname].slice(0, NICKNAME_MAX).join("");
  return { id, nickname: name, color };
}

export function parseCursor(value: unknown): PresenceCursor | null {
  if (!isLatLng(value)) {
    return null;
  }
  const { t } = value as unknown as Record<string, unknown>;
  if (typeof t !== "number" || !Number.isFinite(t)) {
    return null;
  }
  return { lat: value.lat, lng: value.lng, t };
}

/** 카카오 지도의 확대 단계 */
const MIN_LEVEL = 1;
const MAX_LEVEL = 14;

function isLevel(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= MIN_LEVEL &&
    (value as number) <= MAX_LEVEL
  );
}

export function parseView(value: unknown): PresenceView | null {
  if (!isRecord(value)) {
    return null;
  }
  const { kind, pinId, level } = value;
  if (kind === "fit") {
    return { kind };
  }
  if (!isLevel(level)) {
    return null;
  }
  if (kind === "pin" && isNonEmptyString(pinId)) {
    return { kind, pinId, level };
  }
  if (kind === "free" && isLatLng(value)) {
    return { kind, lat: value.lat, lng: value.lng, level };
  }
  return null;
}

export function parseFollowing(value: unknown): number | null {
  return Number.isSafeInteger(value) && (value as number) >= 0
    ? (value as number)
    : null;
}

export function parseSelection(value: unknown): string | null {
  return isNonEmptyString(value) ? value : null;
}

export function parseDrag(value: unknown): PresenceDrag | null {
  if (!isRecord(value) || !isNonEmptyString(value.pinId) || !isLatLng(value)) {
    return null;
  }
  return { pinId: value.pinId, lat: value.lat, lng: value.lng };
}

export function parsePresence(state: unknown): Presence {
  const record = isRecord(state) ? state : {};
  return {
    participant: parseParticipant(record.participant),
    cursor: parseCursor(record.cursor),
    view: parseView(record.view),
    following: parseFollowing(record.following),
    selection: parseSelection(record.selection),
    drag: parseDrag(record.drag),
    chat: parseChat(record.chat),
  };
}

/* ---------- 기기와 사람 ---------- */

/** 접속한 기기 하나. 한 참여자가 여러 기기로 들어올 수 있다(결정 0009) */
export interface PresenceDevice {
  clientId: number;
  presence: Presence;
}

/** 모든 기기. clientId 순이다 */
export function listDevices(
  states: ReadonlyMap<number, unknown>,
): PresenceDevice[] {
  return [...states.entries()]
    .sort(([a], [b]) => a - b)
    .map(([clientId, state]) => ({ clientId, presence: parsePresence(state) }));
}

/** 내 기기를 뺀 기기. 같은 참여자의 다른 기기는 남긴다. 커서는 기기마다 그린다 */
export function otherDevices(
  states: ReadonlyMap<number, unknown>,
  myClientId: number,
): PresenceDevice[] {
  return listDevices(states).filter((device) => device.clientId !== myClientId);
}

/** 접속 중인 사람. 참여자 id로 묶었다 */
export interface PresentPerson extends PresenceParticipant {
  clientIds: number[];
  /** 내 기기가 이 사람의 기기 중에 있다 */
  isMe: boolean;
}

/**
 * 참여자 id로 묶은 사람 목록(아바타용). 참여자를 아직 보내지 않은 기기는 뺀다.
 * 나를 맨 앞에, 나머지는 닉네임 순으로 둔다. 닉네임과 색은 clientId가 가장 작은 기기의 값을 쓴다.
 */
export function groupPeople(
  states: ReadonlyMap<number, unknown>,
  myClientId: number,
): PresentPerson[] {
  const people = new Map<string, PresentPerson>();
  for (const { clientId, presence } of listDevices(states)) {
    const participant = presence.participant;
    if (!participant) {
      continue;
    }
    const person = people.get(participant.id);
    if (person) {
      person.clientIds.push(clientId);
      person.isMe ||= clientId === myClientId;
    } else {
      people.set(participant.id, {
        ...participant,
        clientIds: [clientId],
        isMe: clientId === myClientId,
      });
    }
  }
  return [...people.values()].sort((a, b) => {
    if (a.isMe !== b.isMe) {
      return a.isMe ? -1 : 1;
    }
    return (
      a.nickname.localeCompare(b.nickname, "ko") || a.id.localeCompare(b.id)
    );
  });
}

/* ---------- 그리기에 쓰는 값 ---------- */

export interface RemoteCursor {
  clientId: number;
  nickname: string;
  color: string;
  position: LatLng;
  t: number;
  /** 커서 옆에 치는 글. 없으면 null */
  chat: string | null;
}

/** 그릴 커서. 참여자를 모르는 기기는 이름표를 달 수 없어 뺀다 */
export function remoteCursors(
  devices: readonly PresenceDevice[],
): RemoteCursor[] {
  const cursors: RemoteCursor[] = [];
  for (const { clientId, presence } of devices) {
    const { participant, cursor, chat } = presence;
    if (participant && cursor) {
      cursors.push({
        clientId,
        nickname: participant.nickname,
        color: participant.color,
        position: { lat: cursor.lat, lng: cursor.lng },
        t: cursor.t,
        chat,
      });
    }
  }
  return cursors;
}

export interface RemoteDrag {
  clientId: number;
  position: LatLng;
  /** 끄는 사람 색. 참여자를 모르면 null */
  color: string | null;
}

/**
 * 남이 끄는 핀. 핀 id → 지금 위치. 이 핀은 문서의 position 대신 여기에 흐리게 그린다(결정 0016).
 * 두 기기가 같은 핀을 끌면 clientId가 작은 쪽을 쓴다. 어느 화면에서나 같은 쪽이 보인다.
 * isDirectPin으로 직접 핀만 남긴다. 카카오 핀은 끌어서 옮길 수 없다(docs/realtime.md).
 * isDirectPin은 핀 종류만 본다. 내 권한은 보지 않는다. 보기 권한이어도 남이 끄는 핀은 보여야 한다.
 * 그래서 PinView.draggable(편집 권한까지 본 값)을 넘기지 않는다.
 */
export function remoteDrags(
  devices: readonly PresenceDevice[],
  isDirectPin: (pinId: string) => boolean,
): Map<string, RemoteDrag> {
  const drags = new Map<string, RemoteDrag>();
  for (const { clientId, presence } of devices) {
    const { drag, participant } = presence;
    if (drag && isDirectPin(drag.pinId) && !drags.has(drag.pinId)) {
      drags.set(drag.pinId, {
        clientId,
        position: { lat: drag.lat, lng: drag.lng },
        color: participant?.color ?? null,
      });
    }
  }
  return drags;
}

/**
 * 남이 고른 핀. 핀 id → 고른 사람 색. 그 색으로 테두리를 두른다.
 * 여럿이 고르면 clientId가 작은 쪽의 색을 쓴다. 참여자를 모르는 기기는 뺀다.
 */
export function remoteSelections(
  devices: readonly PresenceDevice[],
): Map<string, string> {
  const selections = new Map<string, string>();
  for (const { presence } of devices) {
    const { selection, participant } = presence;
    if (selection && participant && !selections.has(selection)) {
      selections.set(selection, participant.color);
    }
  }
  return selections;
}

/* ---------- 여행 정보 고침 알림 ---------- */

/**
 * 여행 정보(제목, 기간, 지역)를 고친 기기가 보내는 필드 이름(결정 0033).
 * 여행 정보는 문서가 아니라 API 서버에 있다. 다른 기기는 이 값이 바뀌는 것을 보고 여행을 다시 받는다.
 * 값은 고친 시각(밀리초)이다. 기기마다 시계가 다르니 크기를 비교하지 않고 바뀌었는지만 본다.
 */
export const TRIP_REVISION_FIELD = "tripRevision";

/** 여행 정보를 고쳤다고 알린다 */
export function announceTripRevision(
  awareness: Pick<AwarenessLike, "setLocalStateField">,
  revision: number,
): void {
  awareness.setLocalStateField(TRIP_REVISION_FIELD, revision);
}

export function parseTripRevision(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** 내 기기를 뺀 기기들이 알린 값. clientId → 값 */
export function remoteTripRevisions(
  states: ReadonlyMap<number, unknown>,
  myClientId: number,
): Map<number, number> {
  const revisions = new Map<number, number>();
  for (const [clientId, state] of states) {
    if (clientId === myClientId || !isRecord(state)) {
      continue;
    }
    const revision = parseTripRevision(state[TRIP_REVISION_FIELD]);
    if (revision !== null) {
      revisions.set(clientId, revision);
    }
  }
  return revisions;
}

/**
 * 전에 본 값과 비교해 새로 고친 기기가 있는가. 처음 보는 기기의 값도 새것으로 본다.
 * 내가 들어오기 전에 고쳤을 수도 있지만, 여행을 한 번 더 받을 뿐이다.
 */
export function hasNewTripRevision(
  seen: ReadonlyMap<number, number>,
  current: ReadonlyMap<number, number>,
): boolean {
  for (const [clientId, revision] of current) {
    if (seen.get(clientId) !== revision) {
      return true;
    }
  }
  return false;
}
