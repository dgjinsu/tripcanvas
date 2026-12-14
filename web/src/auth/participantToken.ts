// 참여자 토큰(JWT)의 내용만 읽는다. 서명은 확인하지 않는다(결정 0014).
// 서명은 API 서버와 실시간 서버가 확인한다. 화면은 참여자 id, 권한, 만료만 쓴다.

export type Role = "EDIT" | "VIEW";

export interface ParticipantClaims {
  participantId: string;
  tripId: string;
  role: Role;
  /** 만료 시각. 1970년부터 센 초다(JWT `exp`). */
  expiresAt: number;
}

/** 만료 직전 토큰을 쓰다가 연결 중에 끊기지 않게 이만큼 일찍 만료로 본다. */
export const EXPIRY_MARGIN_MS = 60_000;

/** 토큰 내용을 읽는다. 모양이 약속과 다르면 null이다. */
export function decodeParticipantToken(
  token: string,
): ParticipantClaims | null {
  const parts = token.split(".");
  const payloadPart = parts[1];
  if (parts.length !== 3 || payloadPart === undefined) {
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(decodeBase64Url(payloadPart));
  } catch {
    return null;
  }
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const { iss, sub, trip, role, exp } = payload as Record<string, unknown>;
  if (
    iss !== "tripcanvas" ||
    typeof sub !== "string" ||
    typeof trip !== "string" ||
    (role !== "EDIT" && role !== "VIEW") ||
    typeof exp !== "number"
  ) {
    return null;
  }
  return { participantId: sub, tripId: trip, role, expiresAt: exp };
}

/** 이 여행에 지금 쓸 수 있는 토큰인지 본다. 여행이 다르거나 곧 만료되면 못 쓴다. */
export function isUsableFor(
  claims: ParticipantClaims,
  tripId: string,
  nowMs: number,
): boolean {
  return (
    claims.tripId === tripId &&
    claims.expiresAt * 1000 > nowMs + EXPIRY_MARGIN_MS
  );
}

function decodeBase64Url(text: string): string {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
