// 실시간 서버가 여행 문서 연결에 보내는 상태 없는 메시지(결정 0091).
// 모양은 서버의 `realtime/src/server.ts` `PARTICIPANTS_CHANGED`와 같다. 바꾸면 서버도 같이 고친다.

/**
 * 서버가 알린 일.
 * - `participants`: 누가 나갔거나 내보내졌다. 참여자 목록을 다시 받는다.
 */
export type ServerNotice = "participants";

const NOTICES: ReadonlySet<string> = new Set<ServerNotice>(["participants"]);

/** 받은 메시지를 읽는다. 모르는 모양이면 null이다. 서버가 새 메시지를 더해도 화면이 멈추지 않는다 */
export function parseServerNotice(payload: string): ServerNotice | null {
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || !("type" in value)) {
    return null;
  }
  const { type } = value;
  return typeof type === "string" && NOTICES.has(type)
    ? (type as ServerNotice)
    : null;
}
