import type { ConnectionState } from "../realtime/tripConnection";

// 빈 여행의 시작 안내(W11). 핀이 하나도 없을 때 지도 가운데에 띄운다.

export interface StartGuideInput {
  pinCount: number;
  connection: ConnectionState;
  canEdit: boolean;
  /** 오른쪽 패널(핀 카드, 붙여넣기, 숙소, 참여자)이 열려 있다. */
  panelOpen: boolean;
  /** 이번 화면에서 안내를 닫았다. */
  dismissed: boolean;
}

/**
 * 시작 안내를 보일지.
 * 문서를 아직 받지 않았을 때는 핀이 없어 보여도 띄우지 않는다. 서버와 맞췄거나 이 기기 저장본을 읽었을 때만 믿는다.
 * 보기 권한이면 넣을 수 없으니 띄우지 않는다.
 */
export function shouldShowStartGuide({
  pinCount,
  connection,
  canEdit,
  panelOpen,
  dismissed,
}: StartGuideInput): boolean {
  if (!canEdit || dismissed || panelOpen || pinCount > 0) {
    return false;
  }
  return connection.status === "synced" || connection.localLoaded;
}
