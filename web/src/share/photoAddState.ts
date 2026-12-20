import type { ConnectionState } from "../realtime/tripConnection";

// 공유받은 사진으로 찾은 곳을 넣을 수 있는지와 넣은 뒤의 안내(결정 0083).
// 링크 공유의 addState(결정 0039)와 같은 규칙이다. 다른 점은 셋이다.
// - 여러 곳을 한 번에 넣는다.
// - 직접 핀이라 "이미 있음"이 없다.
// - 서버가 받으면 화면이 넣은 결과를 줄에 적고 `pending`을 비운다. 그 뒤로는 다시 연결해도 되돌리지 않는다.

export type PhotoAddState =
  /** 아직 누를 수 없다 */
  | {
      kind: "wait";
      reason: "pick" | "connecting" | "disconnected" | "readOnly";
    }
  | { kind: "ready"; count: number }
  /** 문서에 썼고 서버가 받았다고 알리기를 기다린다 */
  | { kind: "sending" }
  /** 문서에 썼지만 연결이 끊겼다. `savedHere`면 이 기기에 남아 여행 화면이 보낸다 */
  | { kind: "offline"; savedHere: boolean }
  /** 서버가 받았다 */
  | { kind: "done" };

export interface PhotoAddInput {
  /** 넣을 수 있는 줄 수(체크했고 아직 넣지 않았다) */
  ready: number;
  /** 이 화면이 넣었지만 서버가 받은 것을 아직 보지 못한 핀 id. 없으면 null이다 */
  pending: readonly string[] | null;
  connection: ConnectionState;
  /** 서버가 아직 받았다고 알리지 않은 내 변경이 있다 */
  hasUnsent: boolean;
  /** 이 연결의 문서에 있는 핀 id */
  pinIds: ReadonlySet<string>;
  /** 이 기기의 여행 화면이 편집 권한으로 열린다 */
  opensToEdit: boolean;
}

export function photoAddState({
  ready,
  pending,
  connection,
  hasUnsent,
  pinIds,
  opensToEdit,
}: PhotoAddInput): PhotoAddState {
  const { status, localLoaded } = connection;
  if (pending !== null && pending.length > 0) {
    // 토큰을 새로 받으면 문서를 새로 연다. 그 문서에 넣은 핀이 없으면 보낸 것이 아니다.
    // 함께 넣은 핀이라 하나라도 있으면 모두 같은 변경에 들어 있다. 남이 그사이 지운 핀은 빠질 수 있다.
    const here = pending.some((pinId) => pinIds.has(pinId));
    if (here && status === "synced" && !hasUnsent) {
      return { kind: "done" };
    }
    if (here || status !== "synced") {
      return status === "disconnected" ||
        status === "unavailable" ||
        status === "rejected"
        ? { kind: "offline", savedHere: here && localLoaded && opensToEdit }
        : { kind: "sending" };
    }
    // 서버와 맞췄는데 핀이 없다. 다시 누를 수 있게 아래로 간다.
  }
  if (connection.readOnly) {
    return { kind: "wait", reason: "readOnly" };
  }
  if (status !== "synced") {
    return {
      kind: "wait",
      reason:
        status === "connecting" || status === "connected"
          ? "connecting"
          : "disconnected",
    };
  }
  return ready > 0
    ? { kind: "ready", count: ready }
    : { kind: "wait", reason: "pick" };
}
