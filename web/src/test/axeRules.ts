// 접근성 자동 점검(axe)에서 빼는 것(결정 0111). 화면 시험과 브라우저 E2E가 같이 쓴다.
// 우리가 고칠 수 없는 바깥 것만 둔다. 빼는 것마다 이유를 적는다.

/** axe가 보지 않는 곳의 CSS 선택자 */
export const AXE_EXCLUDE: readonly { selector: string; why: string }[] = [
  {
    selector: ".maplibregl-control-container",
    why: "해외 지도(MapLibre)가 그리는 저작권 단추다. 지도 위 핀과 묶음은 우리가 그려서 점검한다",
  },
  {
    selector: ".bn-container",
    why: "핀 페이지의 BlockNote 편집기다. 편집기 안의 메뉴와 칸은 라이브러리가 그린다",
  },
];

/**
 * 끄는 규칙. 지금은 없다.
 * 카카오 지도 SDK는 시험에서 가짜로 바꿔 끼우므로(jsdom은 `fakeMapView`, E2E는 `e2e/fakes/kakaoMapSdk.js`) SDK가 그리는 바탕은 점검에 나오지 않는다.
 */
export const AXE_RULES_OFF: readonly string[] = [];
