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
