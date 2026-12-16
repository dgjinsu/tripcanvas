// 빈 여행의 시작 안내(W11). 핀이 하나도 없을 때 지도 가운데에 띄운다.

export interface StartGuideInput {
  pinCount: number;
  /**
   * 이 화면을 연 뒤 서버와 문서를 한 번이라도 맞췄다.
   * 이 기기 저장본만으로는 믿지 않는다. 저장본이 비어 있어도 다 읽었다고 알리기 때문이다.
   */
  everSynced: boolean;
  canEdit: boolean;
  /** 오른쪽 패널(핀 카드, 붙여넣기, 숙소, 참여자)이 열려 있다. */
  panelOpen: boolean;
  /** 장소를 찾는 중이거나 찾은 결과가 검색칸에 남아 있다. */
  searching: boolean;
  /** 이번 화면에서 안내를 닫았다. */
  dismissed: boolean;
}

/**
 * 시작 안내를 보일지.
 * 서버와 맞추기 전에는 핀이 없어 보여도 띄우지 않는다. 남이 넣은 핀이 아직 오지 않았을 수 있다.
 * 한 번 맞춘 뒤에는 끊겨도 문서의 핀 수를 믿는다.
 * 보기 권한이면 넣을 수 없으니 띄우지 않는다.
 * 장소를 검색하는 동안에는 숨긴다. 가운데 안내가 검색 결과의 미리보기 핀을 덮기 때문이다.
 */
export function shouldShowStartGuide({
  pinCount,
  everSynced,
  canEdit,
  panelOpen,
  searching,
  dismissed,
}: StartGuideInput): boolean {
  return (
    everSynced &&
    canEdit &&
    !dismissed &&
    !panelOpen &&
    !searching &&
    pinCount === 0
  );
}
