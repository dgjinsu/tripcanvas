import { isApiError } from "../api/client";
import {
  decodeParticipantToken,
  type ParticipantClaims,
} from "./participantToken";
import {
  readInviteCode,
  readUsableToken,
  removeToken,
  saveToken,
  type KeyValueStorage,
} from "./tokenStorage";

// 여행 화면에 들어갈 참여자 토큰을 찾는다(결정 0014, 0009).
// 1. 이 기기에 쓸 수 있는 토큰이 있으면 쓴다.
// 2. 없으면 로그인한 만든 사람인지 보고 세션으로 다시 받는다.
// 3. 만든 사람이 아니고 초대 코드가 남아 있으면 그 입장 화면으로 보낸다.

export type TripAccess =
  | { kind: "token"; token: string; claims: ParticipantClaims }
  /** 초대받은 사람. 입장 화면에서 이름을 다시 고른다. */
  | { kind: "join"; inviteCode: string }
  /** 로그인하지 않았고 초대 코드도 없다. */
  | { kind: "login" }
  /** 로그인했지만 내 여행이 아니고 초대 코드도 없다. */
  | { kind: "forbidden" }
  | { kind: "notFound" };

export interface AccessDeps {
  storage: KeyValueStorage;
  now: () => number;
  /** 로그인했는지. 401이면 false다. */
  isLoggedIn: () => Promise<boolean>;
  /** 만든 사람의 토큰을 다시 받는다. 내 여행이 아니면 403을 던진다. */
  issueOwnerToken: (tripId: string) => Promise<string>;
}

export interface ResolveOptions {
  /** 저장된 토큰을 서버가 거절했다. 지우고 다시 받는다. */
  discardStored?: boolean;
}

export async function resolveTripAccess(
  tripId: string,
  deps: AccessDeps,
  { discardStored = false }: ResolveOptions = {},
): Promise<TripAccess> {
  if (discardStored) {
    removeToken(deps.storage, tripId);
  } else {
    const stored = readUsableToken(deps.storage, tripId, deps.now());
    if (stored !== null) {
      return { kind: "token", ...stored };
    }
  }

  const loggedIn = await deps.isLoggedIn();
  if (loggedIn) {
    try {
      const token = await deps.issueOwnerToken(tripId);
      const claims = decodeParticipantToken(token);
      if (claims === null) {
        throw new Error("API가 준 참여자 토큰을 읽지 못했다");
      }
      saveToken(deps.storage, tripId, token);
      return { kind: "token", token, claims };
    } catch (error) {
      if (isApiError(error, 404)) {
        return { kind: "notFound" };
      }
      if (!isApiError(error, 403) && !isApiError(error, 401)) {
        throw error;
      }
    }
  }

  const inviteCode = readInviteCode(deps.storage, tripId);
  if (inviteCode !== null) {
    return { kind: "join", inviteCode };
  }
  return loggedIn ? { kind: "forbidden" } : { kind: "login" };
}
