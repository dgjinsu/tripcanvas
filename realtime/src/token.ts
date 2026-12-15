import { jwtVerify } from "jose";

/** 참여자 권한. `VIEW`는 읽기 전용 연결로 받는다. */
export type Role = "EDIT" | "VIEW";

/** 토큰에서 확인한 참여자. Hocuspocus context에 그대로 둔다. */
export interface Participant {
  participantId: string;
  tripId: string;
  role: Role;
}

/** API 서버가 발급하는 참여자 토큰의 `iss`(결정 0014). */
export const TOKEN_ISSUER = "tripcanvas";

// 여행 id와 참여자 id는 UUID다(결정 0013). 버전은 보지 않는다.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 참여자 토큰(JWT)을 확인한다. 서명(HS256), `iss`, `exp`를 보고 내용의 모양을 확인한다.
 * 하나라도 틀리면 던진다. DB나 API 서버에 묻지 않는다.
 */
export async function verifyParticipantToken(
  token: string,
  secret: Uint8Array,
): Promise<Participant> {
  const { payload } = await jwtVerify(token, secret, {
    algorithms: ["HS256"],
    issuer: TOKEN_ISSUER,
    requiredClaims: ["exp", "sub", "trip", "role"],
  });
  const { sub, trip, role } = payload;
  if (typeof sub !== "string" || !UUID_PATTERN.test(sub)) {
    throw new Error("토큰의 sub가 UUID가 아니다");
  }
  if (typeof trip !== "string" || !UUID_PATTERN.test(trip)) {
    throw new Error("토큰의 trip이 UUID가 아니다");
  }
  if (role !== "EDIT" && role !== "VIEW") {
    throw new Error("토큰의 role이 EDIT나 VIEW가 아니다");
  }
  return { participantId: sub, tripId: trip, role };
}

/** 여행 문서 이름 `trip:{여행 id}`. */
export function tripDocumentName(tripId: string): string {
  return `trip:${tripId}`;
}

/** 핀 페이지 문서 이름 `page:{여행 id}:{핀 id}`(결정 0028). */
export function pageDocumentName(tripId: string, pinId: string): string {
  return `page:${tripId}:${pinId}`;
}

// 핀 id는 브라우저가 crypto.randomUUID()로 짓는다. 소문자만 받는다.
// 대소문자를 섞어 받으면 한 핀의 페이지가 문서 둘로 갈라진다.
const PIN_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * 이 참여자가 이 이름의 문서를 열 수 있는지 본다(결정 0028).
 * 토큰의 여행 문서와, 그 여행 아래의 핀 페이지만 열 수 있다.
 * 핀이 여행 문서에 지금 있는지는 보지 않는다. 서버는 문서를 읽지 않고, 지운 핀도 되돌리면 돌아오기 때문이다.
 */
export function canOpenDocument(
  documentName: string,
  participant: Participant,
): boolean {
  if (documentName === tripDocumentName(participant.tripId)) {
    return true;
  }
  const prefix = pageDocumentName(participant.tripId, "");
  return (
    documentName.startsWith(prefix) &&
    PIN_ID_PATTERN.test(documentName.slice(prefix.length))
  );
}
