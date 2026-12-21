import {
  decodeParticipantToken,
  isUsableFor,
  type ParticipantClaims,
} from "./participantToken";

// 참여자 토큰과 초대 코드를 여행마다 localStorage에 둔다(결정 0014).

export type KeyValueStorage = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

const TOKEN_PREFIX = "tripcanvas.token.";
const INVITE_PREFIX = "tripcanvas.invite.";

export function tokenKey(tripId: string): string {
  return TOKEN_PREFIX + tripId;
}

export function inviteKey(tripId: string): string {
  return INVITE_PREFIX + tripId;
}

export interface StoredToken {
  token: string;
  claims: ParticipantClaims;
}

/** 이 여행에 지금 쓸 수 있는 토큰을 꺼낸다. 없거나 만료됐으면 null이다. */
export function readUsableToken(
  storage: KeyValueStorage,
  tripId: string,
  nowMs: number,
): StoredToken | null {
  const token = storage.getItem(tokenKey(tripId));
  if (token === null) {
    return null;
  }
  const claims = decodeParticipantToken(token);
  if (claims === null || !isUsableFor(claims, tripId, nowMs)) {
    return null;
  }
  return { token, claims };
}

/**
 * 이 여행의 토큰을 만료와 상관없이 꺼낸다. 다른 여행의 토큰이거나 읽지 못하면 null이다.
 * 인터넷이 없어 새 토큰을 받지 못할 때 저장본을 열려고 쓴다(결정 0077).
 */
export function readStoredToken(
  storage: KeyValueStorage,
  tripId: string,
): StoredToken | null {
  const token = storage.getItem(tokenKey(tripId));
  const claims = token === null ? null : decodeParticipantToken(token);
  if (token === null || claims === null || claims.tripId !== tripId) {
    return null;
  }
  return { token, claims };
}

export function saveToken(
  storage: KeyValueStorage,
  tripId: string,
  token: string,
): void {
  storage.setItem(tokenKey(tripId), token);
}

export function removeToken(storage: KeyValueStorage, tripId: string): void {
  storage.removeItem(tokenKey(tripId));
}

/** 초대 링크로 들어온 뒤 토큰과 그때 쓴 초대 코드를 함께 둔다. */
export function saveJoin(
  storage: KeyValueStorage,
  tripId: string,
  token: string,
  inviteCode: string,
): void {
  storage.setItem(tokenKey(tripId), token);
  storage.setItem(inviteKey(tripId), inviteCode);
}

export function readInviteCode(
  storage: KeyValueStorage,
  tripId: string,
): string | null {
  return storage.getItem(inviteKey(tripId));
}

/** 이 기기에 쓸 수 있는 토큰이 있는 여행들. 내 여행 목록의 "초대받은 여행"에 쓴다. */
export function listUsableTokens(
  storage: KeyValueStorage,
  nowMs: number,
): { tripId: string; stored: StoredToken }[] {
  const ids: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (key !== null && key.startsWith(TOKEN_PREFIX)) {
      ids.push(key.slice(TOKEN_PREFIX.length));
    }
  }
  return ids.flatMap((tripId) => {
    const stored = readUsableToken(storage, tripId, nowMs);
    return stored === null ? [] : [{ tripId, stored }];
  });
}

/** 이 초대 코드로 들어온 적 있는 여행 id를 찾는다. */
export function findTripIdByInviteCode(
  storage: KeyValueStorage,
  inviteCode: string,
): string | null {
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (
      key !== null &&
      key.startsWith(INVITE_PREFIX) &&
      storage.getItem(key) === inviteCode
    ) {
      return key.slice(INVITE_PREFIX.length);
    }
  }
  return null;
}
