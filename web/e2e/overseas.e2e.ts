import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectTripOpen, joinTrip, openBrowser } from "./browser";
import { OVERSEAS_ACCOUNT } from "./fakes/kakaoLogin";
import { NOODLE_BAR, TAKOYAKI } from "./fakes/world";

// 해외 여행(결정 0087, 0088, 0096), 원이 아닌 통화의 가계부(결정 0094), 만든 여행이 있는 탈퇴(결정 0089).
// 처음 로그인해 약관을 하나씩 확인하고 동의한다(결정 0093). 일본 여행을 만들고 영어(Photon)와 한국어(Nominatim)로 찾아 핀을 넣으면
// 같이 들어온 사람의 화면에 뜬다. 엔으로 쓴 돈을 적으면 원화로 정산한다. 만든 사람이 탈퇴하면 그 여행이 함께 사라진다.
// 여행 관리 장면(owner.e2e.ts)과 나란히 돈다. 그래서 다른 카카오 계정으로 로그인한다.

const OWNER = OVERSEAS_ACCOUNT.nickname;
const GUEST = "서연";
const TITLE = "오사카 먹거리 여행";

test("해외 여행에서 같이 장소를 모으고, 엔으로 쓴 돈을 원화로 정산하고, 탈퇴하면 여행이 사라진다", async ({
  browser,
}) => {
  /** 가짜로 바꾸지 않은 바깥 요청. 하나라도 있으면 실패다 */
  const outside: string[] = [];
  const owner = await openBrowser(browser, outside);

  await test.step("처음 로그인하면 약관을 읽고 하나씩 동의한다. 동의하기 전에 새로 고쳐도 다시 묻는다", async () => {
    await owner.goto("/");
    await continueWithKakao(owner);
    const agree = owner.getByRole("button", { name: "동의하고 시작하기" });
    const terms = owner.getByRole("checkbox", { name: /이용약관에 동의해요/ });
    const privacy = owner.getByRole("checkbox", {
      name: /개인정보 수집과 이용에 동의해요/,
    });

    // 약관은 새 탭에서 읽는다. 적던 동의는 그대로다.
    await terms.check();
    const [termsTab] = await Promise.all([
      owner.waitForEvent("popup"),
      owner
        .getByRole("link", { name: "이용약관 보기, 새 탭에서 열려요" })
        .click(),
    ]);
    await expect(
      termsTab.getByRole("article", { name: "이용약관" }),
    ).toBeVisible();
    await termsTab.close();
    await expect(terms).toBeChecked();
    await expect(agree).toBeDisabled();

    // 아직 동의하지 않았다. 새로 고치면 처음부터 다시 묻는다.
    await owner.reload();
    await expect(
      owner.getByRole("heading", { name: "반가워요, 처음 오셨네요" }),
    ).toBeVisible();
    await expect(terms).not.toBeChecked();

    await terms.check();
    await privacy.check();
    await expect(
      owner.getByRole("checkbox", { name: "모두 동의해요" }),
    ).toBeChecked();
    await agree.click();
    await expect(
      owner.getByRole("heading", { name: `${OWNER}님, 환영해요` }),
    ).toBeVisible();
    await owner.getByRole("button", { name: "새 여행 만들기" }).click();
  });

  await test.step("나라를 일본으로 골라 여행을 만들면 해외 지도로 열린다", async () => {
    const form = owner.getByRole("form", { name: "새 여행 만들기" });
    await form.getByLabel("제목").fill(TITLE);
    await form.getByLabel("시작 날짜").fill("2030-07-10");
    await form.getByLabel("끝 날짜").fill("2030-07-12");
    await form.getByRole("combobox", { name: "나라" }).selectOption("JP");
    await form.getByLabel("지역").fill("오사카");
    await form.getByRole("button", { name: "여행 만들기" }).click();
    await expectTripOpen(owner, TITLE);
    await expectWorldMap(owner);
  });

  const guest = await openBrowser(browser, outside);

  await test.step("초대 링크로 다른 사람이 들어오면 같은 해외 지도를 본다", async () => {
    await owner.getByRole("button", { name: "초대", exact: true }).click();
    const invites = owner.getByRole("dialog", { name: "초대" });
    const link = invites.getByRole("textbox", { name: "편집용 링크" });
    await expect(link).toHaveValue(/\/join\//);
    const inviteLink = await link.inputValue();
    await invites.getByRole("button", { name: "닫기" }).click();

    await joinTrip(guest, inviteLink, GUEST, TITLE);
    await expectWorldMap(guest);
  });

  await test.step("영어로 찾은 곳(Photon)을 넣으면 다른 사람의 후보와 지도에 뜬다", async () => {
    await owner.getByRole("searchbox", { name: "장소 검색" }).fill("noodle");
    await owner
      .getByRole("button", { name: `${NOODLE_BAR.name} 추가` })
      .click();
    await expect(owner.getByRole("tab", { name: "후보 1" })).toBeVisible();
    await expect(guest.getByRole("tab", { name: "후보 1" })).toBeVisible();
    await expect(mapPin(guest, NOODLE_BAR.name)).toBeVisible();
  });

  await test.step("한국어는 검색을 눌러야 찾는다(Nominatim). 넣으면 다른 사람에게도 뜬다", async () => {
    const search = owner.getByRole("searchbox", { name: "장소 검색" });
    await search.fill("타코야키");
    // 한국어 검색은 칠 때마다 찾지 않는다(결정 0096).
    await expect(
      owner.getByText("한국어는 검색을 누르면 찾아요."),
    ).toBeVisible();
    await owner.getByRole("button", { name: "검색", exact: true }).click();
    await owner.getByRole("button", { name: `${TAKOYAKI.name} 추가` }).click();
    await expect(guest.getByRole("tab", { name: "후보 2" })).toBeVisible();
    await expect(mapPin(guest, TAKOYAKI.name)).toBeVisible();
    await guest.getByRole("tab", { name: "후보 2" }).click();
    for (const name of [NOODLE_BAR.name, TAKOYAKI.name]) {
      await expect(guest.getByRole("tabpanel")).toContainText(name);
    }
  });

  await test.step("엔으로 쓴 돈을 적으면 오늘 환율(Frankfurter)로 바꿔 원화로 나눈다", async () => {
    const ledger = await openLedger(owner);
    await ledger.getByRole("button", { name: "쓴 돈 적기" }).click();
    const form = ledger.getByRole("form", { name: "쓴 돈 적기" });
    // 일본 여행이라 처음 통화가 엔이다. 엔은 100엔 단위로 보인다.
    await expect(form.getByRole("combobox", { name: "통화" })).toHaveValue(
      "JPY",
    );
    await expect(form.getByRole("textbox", { name: "환율" })).toHaveValue(
      "950",
    );
    await expect(form).toContainText(
      "7월 1일 기준 환율이에요. 출처는 Frankfurter예요.",
    );
    await form
      .getByRole("textbox", { name: "무엇에 썼나요?" })
      .fill("타코야키");
    await form.getByRole("textbox", { name: "금액" }).fill("4800");
    await expect(form).toContainText("45,600원");
    await form.getByRole("button", { name: "넣기" }).click();
    await form.getByRole("button", { name: "닫기" }).click();

    const row = ledger
      .getByRole("list", { name: "쓴 돈" })
      .getByRole("listitem");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("타코야키");
    await expect(row).toContainText("JP¥4,800");
    await expect(row).toContainText("45,600원");
    await expect(ledger).toContainText("원래 통화로 JP¥4,800");
    await expectLedger(ledger, { total: "45,600원", mine: "22,800원" });
    await expectTransfer(ledger, `${GUEST} → ${OWNER}`, "22,800원");
  });

  await test.step("다른 사람의 가계부에도 같은 줄과 정산이 보인다", async () => {
    const ledger = await openLedger(guest);
    await expect(
      ledger.getByRole("list", { name: "쓴 돈" }).getByRole("listitem"),
    ).toContainText("JP¥4,800");
    await expectLedger(ledger, { total: "45,600원", mine: "22,800원" });
    await expectTransfer(ledger, `${GUEST} → ${OWNER}`, "22,800원");
  });

  await test.step("만든 사람이 탈퇴하면 같이 쓰던 여행도 지워지고, 다른 사람의 창도 닫힌다", async () => {
    await owner.getByRole("link", { name: "내 여행" }).click();
    await owner.getByRole("link", { name: `${OWNER}님 계정` }).click();
    await expect(owner).toHaveURL("/account");
    await owner.getByRole("button", { name: "회원 탈퇴" }).click();
    const dialog = owner.getByRole("dialog", { name: "탈퇴할까요?" });
    await expect(dialog).toContainText("내가 만든 여행 1개");
    await expect(
      dialog.getByRole("region", {
        name: "다른 사람과 함께 쓰는 여행도 지워져요",
      }),
    ).toContainText(`${TITLE} · 나 말고 1명`);
    await dialog.getByRole("button", { name: "탈퇴하기" }).click();

    await expect(owner).toHaveURL("/");
    await expect(
      owner.getByText("탈퇴했어요. 내가 만든 여행을 모두 지웠어요."),
    ).toBeVisible();
    await expect(
      guest.getByRole("heading", { name: "이 초대 링크로는 들어갈 수 없어요" }),
    ).toBeVisible();
    await expect(guest.getByText("여행이 지워졌을 수 있어요")).toBeVisible();
  });

  await test.step("같은 카카오 계정으로 다시 가입하면 내 여행이 비어 있다", async () => {
    await continueWithKakao(owner);
    await owner.getByRole("checkbox", { name: "모두 동의해요" }).check();
    await owner.getByRole("button", { name: "동의하고 시작하기" }).click();
    await owner.getByRole("button", { name: "새 여행 만들기" }).click();
    await expect(owner.getByText("아직 만든 여행이 없어요.")).toBeVisible();
  });

  expect(outside).toEqual([]);
});

/** 첫 화면에서 가짜 카카오 로그인을 지나 약관 동의 화면까지 간다. 처음 가입하는 사람이다 */
async function continueWithKakao(page: Page): Promise<void> {
  await page.getByRole("link", { name: "카카오로 시작하기" }).click();
  await page.getByRole("link", { name: `${OWNER}(으)로 계속하기` }).click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", { name: "반가워요, 처음 오셨네요" }),
  ).toBeVisible();
}

/** MapLibre 지도가 떴다. WebGL이 없거나 스타일을 받지 못하면 실패다 */
async function expectWorldMap(page: Page): Promise<void> {
  const map = page.getByTestId("map-box");
  await expect(map).toHaveClass(/maplibregl-map/);
  await expect(map.locator("canvas")).toBeVisible();
  await expect(page.getByText("지도를 불러오지 못했어요")).toHaveCount(0);
}

/** 지도 위의 핀. 핀 요소의 이름이 장소 이름이다 */
function mapPin(page: Page, name: string): Locator {
  return page.getByTestId("map-box").getByLabel(name);
}

async function openLedger(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "가계부", exact: true }).click();
  const ledger = page.getByRole("region", { name: "가계부", exact: true });
  await expect(ledger).toBeVisible();
  return ledger;
}

/** 정산에 보낼 돈이 한 줄만 있다 */
async function expectTransfer(
  ledger: Locator,
  people: string,
  amount: string,
): Promise<void> {
  const transfer = ledger
    .getByRole("region", { name: "정산" })
    .getByRole("listitem");
  await expect(transfer).toHaveCount(1);
  await expect(transfer).toContainText(people);
  await expect(transfer).toContainText(amount);
}

/** 위의 합계. 쓴 돈과 내 몫은 원화다 */
async function expectLedger(
  ledger: Locator,
  { total, mine }: { total: string; mine: string },
): Promise<void> {
  const summary = ledger.getByRole("definition");
  await expect(summary).toHaveText([total, mine]);
}
