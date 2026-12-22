import axe from "axe-core";
import { AXE_EXCLUDE, AXE_RULES_OFF } from "./axeRules";

// 화면 시험(jsdom)에서 axe로 접근성 위반을 찾는다(결정 0111).

/** jsdom에서 볼 수 없어 끄는 규칙. 브라우저 E2E(`e2e/a11y.e2e.ts`)가 본다 */
const JSDOM_ONLY_OFF = [
  // 글자와 바탕의 색은 그려 봐야 안다. jsdom은 그리지 않는다.
  "color-contrast",
  // 문서 제목과 언어는 index.html이 정한다. 시험의 문서는 index.html이 아니다.
  "document-title",
  "html-has-lang",
];

/**
 * 지금 화면의 axe 위반. 없으면 빈 배열이다.
 * `expect(await axeViolations()).toEqual([])`로 쓰면 실패할 때 규칙과 요소가 보인다.
 * @param hiddenByCss 지금 CSS가 숨기는 곳의 선택자. jsdom은 CSS를 읽지 않아 숨긴 것도 보인다. 부르는 곳에 이유를 적는다
 */
export async function axeViolations(
  hiddenByCss: readonly string[] = [],
): Promise<string[]> {
  const exclude = [
    ...AXE_EXCLUDE.map((e) => e.selector),
    ...hiddenByCss,
  ].filter((selector) => document.querySelector(selector) !== null);
  const rules = Object.fromEntries(
    [...JSDOM_ONLY_OFF, ...AXE_RULES_OFF].map((id) => [id, { enabled: false }]),
  );
  const result = await axe.run(
    exclude.length > 0 ? { include: [document], exclude } : document,
    { rules, resultTypes: ["violations"] },
  );
  return result.violations.flatMap((v) =>
    v.nodes.map(
      (n) => `${v.id}: ${n.target.join(" ")} ${n.html.slice(0, 160)}`,
    ),
  );
}
