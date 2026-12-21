import type { CandidateResult } from "../collab/candidates";
import type { ConnectionState } from "../realtime/tripConnection";
import { isRowReady, type PasteRow } from "../tripMap/pasteReview";

// `후보로 넣기`를 누를 수 있는지와 넣은 뒤의 안내(결정 0039). 화면은 이 값을 그리기만 한다.

export type AddState =
  /** 아직 누를 수 없다 */
  | {
      kind: "wait";
      reason: "place" | "connecting" | "disconnected" | "readOnly";
    }
  /** 고른 장소가 이미 이 여행에 있다 */
  | { kind: "exists" }
  | { kind: "ready" }
  /** 문서에 썼고 서버가 받았다고 알리기를 기다린다 */
  | { kind: "sending" }
  /** 문서에 썼지만 연결이 끊겼다. `savedHere`면 이 기기에 남아 여행 화면이 보낸다 */
  | { kind: "offline"; savedHere: boolean }
  /** 서버가 받았다. 다른 사람 화면에도 보인다 */
  | { kind: "done" };

export interface AddInput {
  /** 확인 중인 줄 */
  row: PasteRow | null;
  /** 이 화면에서 넣은 결과 */
  result: CandidateResult | null;
  /** 넣은 핀을 서버가 받은 것을 한 번 봤다 */
  delivered: boolean;
  connection: ConnectionState;
  /** 서버가 아직 받았다고 알리지 않은 내 변경이 있다 */
  hasUnsent: boolean;
  /** 이 연결의 문서에 있는 핀 id */
  pinIds: ReadonlySet<string>;
  /** 넣은 핀을 누가 지운 기록이 문서에 있다. 서버에 갔다가 남이 지웠다 */
  deleted: boolean;
  /** 고른 카카오 장소의 핀이 문서에 있다 */
  alreadyPinned: boolean;
  /** 이 기기의 여행 화면이 편집 권한으로 열린다 */
  opensToEdit: boolean;
}

export function addState({
  row,
  result,
  delivered,
  connection,
  hasUnsent,
  pinIds,
  deleted,
  alreadyPinned,
  opensToEdit,
}: AddInput): AddState {
  const { status, localLoaded } = connection;
  if (result !== null) {
    if (result.status === "exists") {
      return { kind: "exists" };
    }
    // 다시 연결하면 hasUnsent가 잠깐 true로 돌아간다. 한 번 받은 것은 되돌리지 않는다.
    if (delivered) {
      return { kind: "done" };
    }
    // 토큰을 새로 받으면 문서를 새로 연다. 그 문서에 넣은 핀이 없으면 보낸 것이 아니다.
    const here = pinIds.has(result.pinId);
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
    // 남이 지웠으면 넣은 것이다. 다시 넣으면 남이 지운 후보가 되살아난다.
    if (deleted) {
      return { kind: "done" };
    }
    // 기기 저장본이 늦게 실릴 수 있다. 다 읽고 보낼 것이 없을 때만 정말 없는 것으로 본다.
    if (!localLoaded || hasUnsent) {
      return { kind: "sending" };
    }
    // 서버와 맞췄고 저장본에도 핀이 없다. 다시 누를 수 있게 아래로 간다.
  }
  if (connection.readOnly) {
    return { kind: "wait", reason: "readOnly" };
  }
  // 서버와 맞추기 전의 문서로는 같은 장소가 이미 있는지 모른다. 맞춘 뒤에만 쓴다.
  if (status !== "synced") {
    return {
      kind: "wait",
      reason:
        status === "connecting" || status === "connected"
          ? "connecting"
          : "disconnected",
    };
  }
  if (alreadyPinned) {
    return { kind: "exists" };
  }
  return row !== null && isRowReady(row)
    ? { kind: "ready" }
    : { kind: "wait", reason: "place" };
}
