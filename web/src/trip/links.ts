// 같은 출처 아래의 주소를 만든다(결정 0014의 '주소').

/** 초대 링크. `{주소}/join/{코드}` */
export function inviteLink(origin: string, code: string): string {
  return `${origin}/join/${encodeURIComponent(code)}`;
}

/** 실시간 서버 주소. 화면과 같은 출처의 `/realtime`이다. https면 wss를 쓴다. */
export function realtimeUrl(location: {
  protocol: string;
  host: string;
}): string {
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${location.host}/realtime`;
}

/** 여행 문서 이름. 실시간 서버는 토큰의 여행과 이 이름이 맞는지 본다. */
export function tripDocumentName(tripId: string): string {
  return `trip:${tripId}`;
}

// 핀 id는 브라우저가 crypto.randomUUID()로 짓는다. 실시간 서버도 소문자 UUID만 받는다(결정 0028).
const PIN_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * 핀 페이지 문서 이름 `page:{여행 id}:{핀 id}`(결정 0028). 실시간 서버는 토큰의 여행과 이 이름의 여행이 같은지 본다.
 * 핀 id가 소문자 UUID가 아니면 서버가 받지 않으므로 null이다. 그런 핀은 페이지를 열 수 없다.
 */
export function pageDocumentName(tripId: string, pinId: string): string | null {
  return PIN_ID_PATTERN.test(pinId)
    ? `${pageDocumentPrefix(tripId)}${pinId}`
    : null;
}

/** 이 여행의 핀 페이지 문서 이름이 모두 이것으로 시작한다. 기기 저장본을 지울 때 쓴다 */
export function pageDocumentPrefix(tripId: string): string {
  return `page:${tripId}:`;
}

/** 여행 기록 링크(결정 0082). 로그인 없이 연다 */
export function recapLink(origin: string, token: string): string {
  return `${origin}/recap/${encodeURIComponent(token)}`;
}
