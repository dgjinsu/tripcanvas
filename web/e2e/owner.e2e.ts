import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from "@playwright/test";
import { expectTripOpen, joinTrip, openBrowser } from "./browser";
import { OWNER_ACCOUNT } from "./fakes/kakaoLogin";
import { WAVE_HOTEL } from "./fakes/places";
import { WEB_ORIGIN } from "./settings";

// 만든 사람의 여행 관리(F-01, F-02, 결정 0036).
// 카카오로 로그인해 약관에 동의하고(결정 0093), 여행을 만들고, 초대하고, 내보내고, 손님이 스스로 나가고(결정 0085),
// 복사하고(결정 0079), 지우고, 견본을 내 여행으로 만들고(결정 0102), 로그아웃한다. 다시 로그인해 계정 화면에서 탈퇴한다(결정 0089).
// 탈퇴한 뒤 다시 로그인하면 처음처럼 동의를 묻는다.

const OWNER = OWNER_ACCOUNT.nickname;
/** 내보낼 사람과 남을 사람 */
const REMOVED = "준호";
const STAYING = "서연";
/** 내보내진 브라우저가 새 이름으로 들어왔다가 스스로 나간다 */
const LEAVING = "민수";
const TITLE = "강릉 바다 여행";
/** 견본 여행의 제목(결정 0068) */
const DEMO_TITLE = "부산 2박 3일";

test("로그인해 만든 여행에 초대하고, 내보내고, 복사하고, 지운다", async ({
  browser,
}) => {
  /** 가짜로 바꾸지 않은 바깥 요청. 하나라도 있으면 실패다 */
  const outside: string[] = [];
  const owner = await openBrowser(browser, outside);
  await owner
    .context()
    .grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: WEB_ORIGIN,
    });

  await test.step("로그인을 취소하거나 실패하면 첫 화면이 알리고, 다시 로그인할 수 있다", async () => {
    await owner.goto("/");
    for (const answer of ["취소", "끝난 코드로 돌아가기"]) {
      await startLogin(owner);
      await owner.getByRole("link", { name: answer }).click();
      await expect(owner).toHaveURL("/?login=failed");
      await expect(owner.getByRole("alert")).toHaveText(
        "카카오 로그인에 실패했어요. 다시 시도해 주세요.",
      );
    }
  });

  await test.step("처음 로그인하면 약관에 동의하고, 환영 화면에서 새 여행 만들기로 간다", async () => {
    await startLogin(owner);
    await owner.getByRole("link", { name: `${OWNER}(으)로 계속하기` }).click();
    await expect(owner).toHaveURL("/");
    await expect(
      owner.getByRole("heading", { name: "반가워요, 처음 오셨네요" }),
    ).toBeVisible();
    const agree = owner.getByRole("button", { name: "동의하고 시작하기" });
    await expect(agree).toBeDisabled();
    await owner.getByLabel("모두 동의해요").check();
    await agree.click();

    await expect(
      owner.getByRole("heading", { name: `${OWNER}님, 환영해요` }),
    ).toBeVisible();
    await expect(
      owner.getByRole("link", { name: "견본 여행 둘러보기" }),
    ).toHaveAttribute("href", "/demo");
    await owner.getByRole("button", { name: "새 여행 만들기" }).click();
    await expect(owner.getByText(`${OWNER}님`)).toBeVisible();
    await expect(owner.getByText("아직 만든 여행이 없어요.")).toBeVisible();
  });

  await test.step("여행을 만들면 바로 그 여행에 들어간다", async () => {
    const form = owner.getByRole("form", { name: "새 여행 만들기" });
    await form.getByLabel("제목").fill(TITLE);
    await form.getByLabel("시작 날짜").fill("2030-07-05");
    await form.getByLabel("끝 날짜").fill("2030-07-07");
    await form.getByLabel("지역").fill("강릉");
    await expect(form).toContainText("Day 3개가 만들어져요.");
    await form.getByRole("button", { name: "여행 만들기" }).click();
    await expectTripOpen(owner, TITLE);
  });
  const tripUrl = owner.url();

  await test.step("내 여행 목록에 나오고, 눌러서 다시 들어간다", async () => {
    await owner.getByRole("link", { name: "내 여행" }).click();
    const card = owner
      .getByRole("list", { name: "내가 만든 여행: 다가오는 여행" })
      .getByRole("listitem");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText(TITLE);
    await expect(card).toContainText("강릉");
    await expect(card).toContainText("1명");
    await card.getByRole("link").click();
    await expect(owner).toHaveURL(tripUrl);
    await expectTripOpen(owner, TITLE);
  });

  const invites = owner.getByRole("dialog", { name: "초대" });
  const settings = owner.getByRole("dialog", { name: "여행 설정" });

  const firstLink = await test.step("초대 링크를 복사한다", async () => {
    await owner.getByRole("button", { name: "초대", exact: true }).click();
    return copyEditLink(invites);
  });

  await test.step("링크를 새로 만들면 옛 링크가 막힌다", async () => {
    const viewLink = await linkField(invites, "보기용").inputValue();
    await invites
      .getByRole("button", { name: "편집용 링크 새로 만들기" })
      .click();
    await expect(invites.getByRole("status")).toHaveText(
      "편집용 링크를 새로 만들었어요. 새 링크를 보내 주세요.",
    );
    await expect(linkField(invites, "편집용")).not.toHaveValue(firstLink);
    // 다른 권한의 링크는 그대로다.
    await expect(linkField(invites, "보기용")).toHaveValue(viewLink);
    await expectLinkClosed(browser, firstLink, outside);
  });

  await test.step("링크를 끄면 아무도 못 들어오고, 켜면 새 링크가 생긴다", async () => {
    const secondLink = await copyEditLink(invites);
    await closeDialog(invites);
    await owner.getByRole("button", { name: "설정", exact: true }).click();
    const toggle = settings.getByRole("switch", { name: "편집용 링크 켜기" });
    // 서버가 답한 뒤에 바뀌므로 `uncheck()`를 쓰지 않는다.
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect(settings).toContainText("링크가 닫혀 있어요.");
    await expect(linkField(settings, "편집용")).toHaveCount(0);
    await expectLinkClosed(browser, secondLink, outside);

    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect(linkField(settings, "편집용")).not.toHaveValue(secondLink);
  });

  const inviteLink = await copyEditLink(settings);
  await closeDialog(settings);
  const removed = await openBrowser(browser, outside);
  const staying = await openBrowser(browser, outside);

  await test.step("두 사람이 다른 브라우저에서 새 링크로 들어온다", async () => {
    await joinTrip(removed, inviteLink, REMOVED, TITLE);
    await joinTrip(staying, inviteLink, STAYING, TITLE);
    await owner.getByRole("button", { name: "초대", exact: true }).click();
    await staying.getByRole("button", { name: "참여자", exact: true }).click();
    for (const page of [owner, staying]) {
      await expect(member(page, REMOVED)).toContainText("접속 중");
      await expect(page.getByRole("dialog")).toContainText(
        "참여자 3명 · 3명 접속 중",
      );
    }
    // 손님에게는 초대 링크와 내보내기가 없다.
    const guestDialog = staying.getByRole("dialog", { name: "참여자" });
    await expect(guestDialog.getByRole("textbox")).toHaveCount(0);
    await expect(
      guestDialog.getByRole("button", { name: /내보내기/ }),
    ).toHaveCount(0);
  });

  await test.step("내보내면 그 창은 입장 안내로 바뀌고, 남은 사람의 목록에서도 사라진다", async () => {
    await invites.getByRole("button", { name: `${REMOVED} 내보내기` }).click();
    const confirm = invites.getByRole("group", { name: "내보내기 확인" });
    await expect(confirm).toContainText(`${REMOVED}님을 내보낼까요?`);
    await confirm.getByRole("button", { name: "내보내기" }).click();
    await expect(invites.getByRole("status")).toHaveText(
      `${REMOVED}님을 내보냈어요.`,
    );

    for (const page of [owner, staying]) {
      await expect(page.getByRole("dialog")).toContainText(
        "참여자 2명 · 2명 접속 중",
      );
      await expect(member(page, REMOVED)).toHaveCount(0);
      await expect(member(page, STAYING)).toBeVisible();
    }

    await expect(removed).toHaveURL(inviteLink);
    await expect(
      removed.getByText("참여자에서 빠져서 더 볼 수 없어요."),
    ).toBeVisible();
    // 이름을 골라 다시 들어오지 못한다.
    await removed.getByRole("button", { name: "전에 들어왔어요" }).click();
    await expect(removed.getByRole("radio", { name: STAYING })).toBeVisible();
    await expect(removed.getByRole("radio", { name: REMOVED })).toHaveCount(0);
  });

  await test.step("손님이 스스로 나가면 그 창은 첫 화면으로 가고, 남은 사람의 목록에서도 사라진다", async () => {
    // 내보내진 사람도 링크가 있으면 새 이름으로 들어온다.
    // 내보낸 사람의 색은 더 차지하지 않는다. 처음 고른 분홍으로 바로 들어온다(결정 0091).
    await removed.goto(inviteLink);
    await removed
      .getByRole("textbox", { name: "지도에 보일 이름" })
      .fill(LEAVING);
    await expect(removed.getByRole("radio", { name: "분홍" })).toBeChecked();
    await removed.getByRole("button", { name: "편집자로 입장하기" }).click();
    await expectTripOpen(removed, TITLE);
    for (const page of [owner, staying]) {
      await expect(member(page, LEAVING)).toContainText("접속 중");
    }
    await removed.getByRole("button", { name: "참여자", exact: true }).click();
    const dialog = removed.getByRole("dialog", { name: "참여자" });
    await dialog.getByRole("button", { name: "여행에서 나가기" }).click();
    const confirm = dialog.getByRole("group", { name: "여행에서 나가기 확인" });
    await expect(confirm).toContainText(`‘${TITLE}’에서 나갈까요?`);
    await confirm.getByRole("button", { name: "나가기" }).click();

    await expect(removed).toHaveURL("/");
    for (const page of [owner, staying]) {
      await expect(page.getByRole("dialog")).toContainText(
        "참여자 2명 · 2명 접속 중",
      );
      await expect(member(page, LEAVING)).toHaveCount(0);
    }
    // 이 기기에 그 여행의 입장 정보가 남지 않는다.
    const tripId = new URL(owner.url()).pathname.split("/").pop() ?? "";
    expect(
      await removed.evaluate(
        (id) => Object.keys(localStorage).filter((key) => key.endsWith(id)),
        tripId,
      ),
    ).toEqual([]);
  });

  await test.step("장소를 넣고 복사해서 새 여행을 만들면 그 장소가 든 새 여행이 열린다", async () => {
    await closeDialog(invites);
    await owner
      .getByRole("searchbox", { name: "장소 검색" })
      .fill(WAVE_HOTEL.name);
    await owner
      .getByRole("button", { name: `${WAVE_HOTEL.name} 추가` })
      .click();
    await expect(owner.getByRole("tab", { name: "후보 1" })).toBeVisible();

    await owner.getByRole("button", { name: "설정", exact: true }).click();
    await settings.getByRole("button", { name: "복사해서 새 여행" }).click();
    const copy = owner.getByRole("dialog", { name: "복사해서 새 여행" });
    await expect(copy.getByLabel("제목")).toHaveValue(`${TITLE} 복사본`);
    await expect(copy).toContainText("장소 1곳");
    await copy.getByLabel("끝 날짜").fill("2030-07-06");
    await copy.getByRole("button", { name: "복사해서 만들기" }).click();

    await expectTripOpen(owner, `${TITLE} 복사본`);
    expect(owner.url()).not.toBe(tripUrl);
    await expect(owner.getByRole("tab", { name: "후보 1" })).toBeVisible();
    await expect(owner.getByRole("tab")).toHaveText([
      "전체",
      "Day 1",
      "Day 2",
      "후보 1",
    ]);
    // 참여자와 초대는 옮기지 않는다. 나 혼자다.
    await owner.getByRole("button", { name: "초대", exact: true }).click();
    await expect(invites).toContainText("참여자 1명");
    await closeDialog(invites);
  });

  await test.step("복사본을 지우고 처음 여행으로 돌아온다", async () => {
    await owner.getByRole("button", { name: "설정", exact: true }).click();
    await settings.getByRole("button", { name: "여행 삭제" }).click();
    await settings
      .getByRole("group", { name: "여행 삭제 확인" })
      .getByRole("button", { name: "지우기" })
      .click();
    await expect(owner).toHaveURL("/");
    const card = owner
      .getByRole("list", { name: "내가 만든 여행: 다가오는 여행" })
      .getByRole("listitem");
    await expect(card).toHaveCount(1);
    await card.getByRole("link").click();
    await expect(owner).toHaveURL(tripUrl);
    await expectTripOpen(owner, TITLE);
    await owner.getByRole("button", { name: "초대", exact: true }).click();
  });

  await test.step("설정에서 보관하면 목록의 '보관한 여행'에 접히고, 목록에서 되돌린다", async () => {
    await closeDialog(invites);
    await owner.getByRole("button", { name: "설정", exact: true }).click();
    const archive = settings.getByRole("region", { name: "보관" });
    await archive.getByRole("button", { name: "여행 보관하기" }).click();
    await expect(
      archive.getByRole("button", { name: "보관 되돌리기" }),
    ).toBeVisible();
    await closeDialog(settings);

    await owner.getByRole("link", { name: "내 여행" }).click();
    const toggle = owner.getByRole("button", { name: /^보관한 여행/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(
      owner.getByRole("list", { name: "내가 만든 여행: 다가오는 여행" }),
    ).toHaveCount(0);
    await toggle.click();
    const archived = owner.getByRole("list", {
      name: "내가 만든 여행: 보관한 여행",
    });
    await expect(archived.getByRole("listitem")).toHaveCount(1);
    await archived
      .getByRole("button", { name: `${TITLE} 보관 되돌리기` })
      .click();

    const card = owner
      .getByRole("list", { name: "내가 만든 여행: 다가오는 여행" })
      .getByRole("listitem");
    await expect(card).toHaveCount(1);
    await expect(toggle).toHaveCount(0);
    await card.getByRole("link").click();
    await expect(owner).toHaveURL(tripUrl);
    await expectTripOpen(owner, TITLE);
    await owner.getByRole("button", { name: "초대", exact: true }).click();
  });

  await test.step("여행을 지우면 목록이 비고, 열려 있던 창도 닫힌다", async () => {
    await closeDialog(invites);
    await owner.getByRole("button", { name: "설정", exact: true }).click();
    await settings.getByRole("button", { name: "여행 삭제" }).click();
    const confirm = settings.getByRole("group", { name: "여행 삭제 확인" });
    await expect(confirm).toContainText(`‘${TITLE}’을 지울까요?`);
    await confirm.getByRole("button", { name: "지우기" }).click();

    await expect(owner).toHaveURL("/");
    await expect(owner.getByText("아직 만든 여행이 없어요.")).toBeVisible();
    await expect(
      staying.getByRole("heading", {
        name: "이 초대 링크로는 들어갈 수 없어요",
      }),
    ).toBeVisible();
    await expect(staying.getByText("여행이 지워졌을 수 있어요")).toBeVisible();
  });

  await test.step("견본에서 해 본 것을 내 여행으로 만들면 그 내용이 든 새 여행이 열린다", async () => {
    await owner.goto("/demo");
    await expect(
      owner.getByRole("heading", { name: DEMO_TITLE }),
    ).toBeVisible();
    await owner.getByRole("searchbox", { name: "장소 검색" }).fill("태종대");
    await owner.getByRole("button", { name: "태종대 추가" }).click();
    await owner.getByRole("button", { name: "내 여행으로 만들기" }).click();
    await owner
      .getByRole("dialog", { name: "내 여행으로 만들기" })
      .getByRole("link", { name: "카카오로 시작하기" })
      .click();
    // 견본은 로그인했는지 모른다. 이미 로그인했어도 카카오를 한 번 지난다(결정 0102).
    await owner.getByRole("link", { name: `${OWNER}(으)로 계속하기` }).click();
    await expect(
      owner.getByRole("heading", { name: "견본 여행을 내 여행으로 만들어요" }),
    ).toBeVisible();
    await expect(owner.getByLabel("제목")).toHaveValue(DEMO_TITLE);
    await expect(
      owner.getByText(/^내 표 1개와 내 댓글 0개도 옮겨요/),
    ).toBeVisible();
    await owner.getByRole("button", { name: "여행 만들기" }).click();

    await expectTripOpen(owner, DEMO_TITLE);
    await expect(owner.getByRole("tab", { name: "Day 3" })).toBeVisible();
    await owner.getByRole("tab", { name: "Day 1" }).click();
    // 지도 핀의 이름표는 CSS가 감춘다. 일정 패널의 줄을 본다.
    await expect(
      owner
        .getByRole("tabpanel", { name: "Day 1" })
        .getByText("감천문화마을", { exact: true }),
    ).toBeVisible();
    // 견본 검색으로 넣은 곳은 이름과 위치가 든 직접 핀으로 들어온다.
    await owner.getByRole("tab", { name: /^후보/ }).click();
    await expect(
      owner
        .getByRole("tabpanel", { name: /^후보/ })
        .getByText("태종대", { exact: true }),
    ).toBeVisible();
    // 견본 친구는 옮기지 않는다. 나 혼자다.
    await owner.getByRole("button", { name: "초대", exact: true }).click();
    await expect(invites).toContainText("참여자 1명");
    await closeDialog(invites);

    await owner.getByRole("button", { name: "설정", exact: true }).click();
    await settings.getByRole("button", { name: "여행 삭제" }).click();
    await settings
      .getByRole("group", { name: "여행 삭제 확인" })
      .getByRole("button", { name: "지우기" })
      .click();
    await expect(owner).toHaveURL("/");
    await expect(owner.getByText(/^아직 만든 여행이 없어요/)).toBeVisible();
  });

  await test.step("로그아웃하면 새로 고쳐도 첫 화면이다", async () => {
    await owner.getByRole("button", { name: "로그아웃" }).click();
    const login = owner.getByRole("link", { name: "카카오로 시작하기" });
    await expect(login).toBeVisible();
    await owner.reload();
    await expect(login).toBeVisible();
    await expect(owner.getByText(`${OWNER}님`)).toHaveCount(0);
  });

  await test.step("다시 로그인해 계정 화면에서 탈퇴하면 첫 화면이 알리고, 로그인이 끝난다", async () => {
    await startLogin(owner);
    await owner.getByRole("link", { name: `${OWNER}(으)로 계속하기` }).click();
    await owner.getByRole("link", { name: `${OWNER}님 계정` }).click();
    await expect(owner).toHaveURL("/account");
    await expect(owner.getByText("0개", { exact: true })).toBeVisible();

    await owner.getByRole("button", { name: "회원 탈퇴" }).click();
    const dialog = owner.getByRole("dialog", { name: "탈퇴할까요?" });
    await expect(dialog).toContainText("내가 만든 여행은 없어요.");
    await dialog.getByRole("button", { name: "탈퇴하기" }).click();

    await expect(owner).toHaveURL("/");
    await expect(
      owner.getByText("탈퇴했어요. 내가 만든 여행을 모두 지웠어요."),
    ).toBeVisible();
    await owner.reload();
    await expect(
      owner.getByRole("link", { name: "카카오로 시작하기" }),
    ).toBeVisible();
    await expect(owner.getByText(/탈퇴했어요/)).toHaveCount(0);
  });

  await test.step("탈퇴한 뒤 다시 로그인하면 처음처럼 동의를 묻고, 거절하면 가입하지 않는다", async () => {
    await startLogin(owner);
    await owner.getByRole("link", { name: `${OWNER}(으)로 계속하기` }).click();
    await expect(
      owner.getByRole("heading", { name: "반가워요, 처음 오셨네요" }),
    ).toBeVisible();
    await owner.getByRole("button", { name: "동의하지 않아요" }).click();

    await expect(
      owner.getByText(
        "약관에 동의하지 않아 가입하지 않았어요. 로그아웃했어요.",
      ),
    ).toBeVisible();
    await owner.reload();
    await expect(
      owner.getByRole("link", { name: "카카오로 시작하기" }),
    ).toBeVisible();
  });

  expect(outside).toEqual([]);
});

/** 첫 화면에서 카카오 로그인 화면까지 간다 */
async function startLogin(page: Page): Promise<void> {
  await page.getByRole("link", { name: "카카오로 시작하기" }).click();
  await expect(
    page.getByRole("heading", { name: "가짜 카카오 로그인" }),
  ).toBeVisible();
}

function linkField(dialog: Locator, role: "편집용" | "보기용"): Locator {
  return dialog.getByRole("textbox", { name: `${role} 링크` });
}

/** 편집용 링크의 `복사`를 누르고 클립보드에 든 링크를 돌려준다 */
async function copyEditLink(dialog: Locator): Promise<string> {
  const button = dialog.getByRole("button", { name: "편집용 링크 복사" });
  await button.click();
  await expect(button).toHaveText("복사했어요");
  const link = await dialog
    .page()
    .evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(new RegExp(`^${WEB_ORIGIN}/join/.+`));
  await expect(linkField(dialog, "편집용")).toHaveValue(link);
  return link;
}

/** 처음 온 사람이 이 링크를 열면 만료 안내를 본다 */
async function expectLinkClosed(
  browser: Browser,
  link: string,
  outside: string[],
): Promise<void> {
  const stranger = await openBrowser(browser, outside);
  await stranger.goto(link);
  await expect(
    stranger.getByRole("heading", {
      name: "이 초대 링크로는 들어갈 수 없어요",
    }),
  ).toBeVisible();
  await expect(stranger.getByText("링크가 만료되었어요")).toBeVisible();
  await stranger.context().close();
}

/** 열린 참여자 목록에서 그 사람의 줄 */
function member(page: Page, nickname: string): Locator {
  return page
    .getByRole("dialog")
    .getByRole("listitem")
    .filter({ hasText: nickname });
}

async function closeDialog(dialog: Locator): Promise<void> {
  await dialog.getByRole("button", { name: "닫기" }).click();
  await expect(dialog).toHaveCount(0);
}
