import { preloadChunks } from "./components/lazyChunk";

// 개발 서버에서 화면 CSS의 차례를 빌드와 맞춘다(결정 0110).
// 빌드는 화면 CSS를 모두 한 파일로 index.css 앞에 둔다(vite.screenStyles.ts).
// 개발 서버는 처음 여는 화면의 CSS를 받을 때 붙인다. 그러면 index.css 뒤에 오고, 다른 화면의 CSS는 없다.
// 그래서 화면 코드를 차례로 모두 받은 뒤 index.css를 맨 뒤로 옮긴다.
// 핀 페이지와 해외 지도의 CSS는 빌드처럼 열 때 받아 그 뒤에 붙는다.

/** 개발 서버에서만 부른다. 빌드 결과에는 들어가지 않는다 */
export async function matchBuildStyleOrder(): Promise<void> {
  await preloadChunks();
  const base = document.querySelector(
    'style[data-vite-dev-id$="/src/index.css"]',
  );
  if (base) document.head.append(base);
}
