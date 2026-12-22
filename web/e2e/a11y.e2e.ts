import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { AXE_EXCLUDE, AXE_RULES_OFF } from "../src/test/axeRules";
import { openBrowser } from "./browser";

// 주요 화면의 접근성 자동 점검(결정 0111). 화면 시험(jsdom)이 못 보는 대비, 문서 제목과 언어, 숨긴 것을 진짜 브라우저로 본다.
// 로그인이 필요 없는 화면과 견본 여행(/demo)만 연다. 견본 여행은 진짜 여행과 같은 화면을 쓴다(결정 0068).

/** 지금 화면의 axe 위반을 `규칙: 요소` 줄로 */
async function violations(page: Page): Promise<string[]> {
  let builder = new AxeBuilder({ page });
  for (const { selector } of AXE_EXCLUDE) {
    builder = builder.exclude(selector);
  }
  if (AXE_RULES_OFF.length > 0) {
    builder = builder.disableRules([...AXE_RULES_OFF]);
  }
  const result = await builder.analyze();
  return result.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(" ")}`),
  );
}

async function expectClean(page: Page, what: string) {
  await test.step(what, async () => {
    expect(await violations(page), what).toEqual([]);
  });
}

/** 패널을 닫기 단추로 닫는다. 휴대폰은 패널이 툴바를 덮는다 */
async function closePanel(page: Page, name: string) {
  const panel = page.getByRole("group", { name });
  await panel.getByRole("button", { name: "닫기" }).first().click();
  await expect(panel).toBeHidden();
}

/** 툴바 단추로 패널을 열어 보고 닫는다 */
async function checkPanel(page: Page, opener: string | RegExp, panel: string) {
  await page.getByRole("toolbar").getByRole("button", { name: opener }).click();
  await expect(page.getByRole("group", { name: panel })).toBeVisible();
  await expectClean(page, panel);
  await closePanel(page, panel);
}

test("지도 밖 화면에 접근성 위반이 없다", async ({ browser }) => {
  const outside: string[] = [];
  const page = await openBrowser(browser, outside);
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: /카카오로 시작하기/ }),
  ).toBeVisible();
  await expectClean(page, "첫 화면");
  for (const [path, heading] of [
    ["/terms", "약관과 정책"],
    ["/privacy", "약관과 정책"],
    ["/help", "무엇을 도와드릴까요?"],
    ["/no/such/page", "길을 잃은 것 같아요"],
  ] as const) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: heading, level: 1 }),
    ).toBeVisible();
    await expectClean(page, path);
  }
  expect(outside).toEqual([]);
});

test("견본 여행의 지도 화면에 접근성 위반이 없다", async ({ browser }) => {
  const outside: string[] = [];
  const page = await openBrowser(browser, outside);
  await page.goto("/demo");
  await expect(page.getByRole("button", { name: /^1 부산역$/ })).toBeVisible();
  await expectClean(page, "지도와 일정");

  await page.getByRole("tab", { name: /^후보/ }).click();
  await expectClean(page, "후보 목록");
  await page
    .getByRole("region", { name: "일정" })
    .getByRole("button", { name: /다대포해수욕장/ })
    .first()
    .click();
  await expect(page.getByRole("group", { name: "핀 카드" })).toBeVisible();
  await expectClean(page, "핀 카드");
  await closePanel(page, "핀 카드");

  await checkPanel(page, "숙소", "숙소 비교");
  await checkPanel(page, "가계부", "공동 가계부");
  await checkPanel(page, "준비물", "준비물 목록");
  await checkPanel(page, /^정할 것/, "정할 것 목록");

  await page.getByRole("button", { name: "보드 보기" }).click();
  await expect(page.getByRole("region", { name: "보드" })).toBeVisible();
  await expectClean(page, "보드");
  await page.getByRole("button", { name: "지도 보기" }).click();

  for (const opener of ["일정 내보내기", "여행 기록", "참여자"]) {
    await page.getByRole("button", { name: opener }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectClean(page, opener);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  }
  expect(outside).toEqual([]);
});

test("휴대폰의 견본 여행에 접근성 위반이 없다", async ({ browser }) => {
  const outside: string[] = [];
  const page = await openBrowser(browser, outside);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/demo");
  await expect(page.getByRole("region", { name: "일정 시트" })).toBeVisible();
  await expectClean(page, "시트");
  await checkPanel(page, "가계부", "공동 가계부");
  await checkPanel(page, "준비물", "준비물 목록");
  expect(outside).toEqual([]);
});
