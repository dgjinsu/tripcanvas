import { fileURLToPath } from "node:url";
import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { WEB_ORIGIN } from "./settings";

// 장면들이 같이 쓰는 브라우저 다루기.

/** 가짜 해외 지도 스타일. 타일, 글꼴, 아이콘을 받지 않는다. 핀은 HTML 요소라 그대로 보인다 */
const WORLD_MAP_STYLE = {
  version: 8,
  name: "e2e",
  sources: {},
  layers: [
    {
      id: "background",
      type: "background",
      paint: { "background-color": "#dfe8ef" },
    },
  ],
};

/**
 * 쿠키와 저장소가 따로인 새 브라우저. 사람마다 하나씩 연다.
 * 가짜로 바꾸지 않은 바깥 요청은 막고 `outside`에 적는다. 장면 끝에서 비어 있는지 본다.
 */
export async function openBrowser(
  browser: Browser,
  outside: string[],
): Promise<Page> {
  const context = await browser.newContext();
  await replaceOutside(context, outside);
  return context.newPage();
}

/** 초대 링크를 열어 이름을 적고 들어와 여행 문서를 맞출 때까지 기다린다 */
export async function joinTrip(
  page: Page,
  inviteUrl: string,
  nickname: string,
  title: string,
): Promise<void> {
  await page.goto(inviteUrl);
  await page.getByRole("textbox", { name: "지도에 보일 이름" }).fill(nickname);
  await page.getByRole("button", { name: "편집자로 입장하기" }).click();
  await expectTripOpen(page, title);
}

/** 여행 화면이 떴고 실시간 서버와 문서를 맞췄다 */
export async function expectTripOpen(page: Page, title: string): Promise<void> {
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.getByRole("status", { name: "연결 상태" })).toHaveText(
    "실시간으로 연결됐어요",
  );
}

/**
 * 바깥으로 나가는 요청을 막는다. 카카오 지도 SDK는 가짜를, 글꼴은 빈 CSS를 주고, 카카오톡 공유 SDK는 막기만 하고, 나머지는 막고 적어 둔다.
 * 가짜 카카오 로그인 화면은 API 서버의 리다이렉트로 열려 여기를 지나지 않는다.
 */
async function replaceOutside(
  context: BrowserContext,
  outside: string[],
): Promise<void> {
  const fakeSdk = fileURLToPath(
    new URL("fakes/kakaoMapSdk.js", import.meta.url),
  );
  await context.route(
    (url) => url.origin !== WEB_ORIGIN,
    async (route) => {
      const url = new URL(route.request().url());
      if (url.host === "dapi.kakao.com" && url.pathname === "/v2/maps/sdk.js") {
        await route.fulfill({ contentType: "text/javascript", path: fakeSdk });
      } else if (
        url.host === "tiles.openfreemap.org" &&
        url.pathname.startsWith("/styles/")
      ) {
        // 해외 지도(MapLibre)는 진짜로 뜬다. 스타일만 타일 없는 바탕색 하나로 바꾼다(결정 0087).
        await route.fulfill({ json: WORLD_MAP_STYLE });
      } else if (url.host === "fonts.googleapis.com") {
        await route.fulfill({ contentType: "text/css", body: "" });
      } else if (
        url.host === "t1.kakaocdn.net" &&
        url.pathname.startsWith("/kakao_js_sdk/")
      ) {
        // 카카오톡 공유 SDK(결정 0107). SRI가 붙어 가짜로 바꿀 수 없다. 막으면 카카오톡 단추만 빠진다.
        await route.abort();
      } else {
        outside.push(url.href);
        await route.abort();
      }
    },
  );
}
