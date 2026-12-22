import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

// 화면 CSS는 예전처럼 한 파일로 묶어 첫 화면에서 받는다(결정 0110).
// 경로마다 자바스크립트를 나누면 CSS도 따라 나뉜다. 그러면 화면이 두 가지로 달라진다.
// - 처음 여는 화면의 CSS가 index.css 뒤에 붙는다. 우선순위가 같은 규칙은 뒤의 것이 이겨서 `.card`의 간격 같은 공용 값이 바뀐다.
// - 다른 화면의 CSS에 있는 클래스가 없다. 공유받기 화면은 tripMap.css의 `.btn.small`을 쓴다.
// 그래서 src/의 CSS는 모두 `screens` 파일에, index.css는 `base` 파일에 둔다. 첫 화면 HTML이 이 차례로 둘을 건다.
// 핀 페이지(BlockNote)와 해외 지도(MapLibre)의 CSS는 전처럼 열 때 받아 index.css 뒤에 붙는다.

// src/는 이 파일 옆의 폴더로 찾는다. 폴더 이름(web)에 기대지 않는다. 운영 이미지는 /src에서 빌드한다.
const SRC_DIR = slashes(fileURLToPath(new URL("./src/", import.meta.url)));

function slashes(path: string): string {
  return path.replace(/\\/g, "/").toLowerCase();
}

/** src/ 안의 CSS면 src/ 뒤의 경로, 아니면 null */
function srcCssPath(id: string): string | null {
  const path = slashes(id);
  return path.startsWith(SRC_DIR) && path.endsWith(".css")
    ? path.slice(SRC_DIR.length)
    : null;
}

/** rolldown `output.codeSplitting.groups`에 넣는다 */
export const screenStyleGroups = [
  {
    name: "screens",
    test: (id: string) => {
      const path = srcCssPath(id);
      // 열 때 받는 CSS. 핀 페이지의 CSS는 BlockNote와 함께 받는다
      return (
        path !== null && path !== "index.css" && !path.startsWith("pinpage/")
      );
    },
  },
  { name: "base", test: (id: string) => srcCssPath(id) === "index.css" },
];

/** 첫 화면 HTML에 screens가 base보다 앞에 걸렸는지 본다. 차례가 바뀌면 화면이 달라지므로 빌드를 멈춘다 */
export function screenStyleOrder(): Plugin {
  return {
    name: "tripcanvas-screen-style-order",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const links = [
          ...html.matchAll(
            /<link rel="stylesheet"[^>]*href="[^"]*\/(screens|base)-[\w-]+\.css"/g,
          ),
        ].map((match) => match[1]);
        if (links.join(",") !== "screens,base") {
          throw new Error(
            `첫 화면 CSS가 screens, base 차례로 걸리지 않았다(${links.join(", ") || "없음"}). vite.screenStyles.ts를 고친다`,
          );
        }
        return html;
      },
    },
  };
}
