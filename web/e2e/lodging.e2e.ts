import { fileURLToPath } from "node:url";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { ALLEY_HOUSE, MOON_STAY, PIER_HOTEL, WAVE_HOTEL } from "./fakes/places";
import { seedTrip, type SeededTrip } from "./seed";
import { WEB_ORIGIN } from "./settings";

// 하나뿐인 브라우저 E2E: 숙소 고르기(F-11 ~ F-13).
// 두 사람이 각자 브라우저로 들어와 링크를 모으고, 비교하고, 투표하고, 확정해 동선에 넣는다.

/**
 * 붙여 넣을 숙소 네 곳. `.invalid`는 어디로도 풀리지 않는 도메인이라(RFC 6761) 서버가 링크를 읽지 못한다.
 * 그래서 화면이 장소 이름을 묻는다. 바깥 사이트에 기대지 않고 진짜 서버의 미리보기를 끝까지 지난다.
 */
const LODGINGS = [
  {
    host: "wave-hotel.invalid",
    query: "해운대 파도호텔",
    name: WAVE_HOTEL.name,
    price: "18만",
    shownPrice: "18만 원",
  },
  {
    host: "moon-stay.invalid",
    query: "광안리 달빛스테이",
    name: MOON_STAY.name,
    price: "145,000",
    shownPrice: "14만 5,000원",
  },
  {
    host: "alley-house.invalid",
    query: "서면 골목게스트하우스",
    name: ALLEY_HOUSE.name,
    price: "60000",
    shownPrice: "6만 원",
  },
  {
    host: "pier-hotel.invalid",
    query: "남포 부두호텔",
    name: PIER_HOTEL.name,
    price: "9만 9000원",
    shownPrice: "9만 9,000원",
  },
];

const WINNER = MOON_STAY.name;
const LOSERS = LODGINGS.map((l) => l.name).filter((name) => name !== WINNER);

test("숙소 링크를 모아 투표하고 확정하면 두 사람의 동선에 들어간다", async ({
  browser,
}) => {
  const trip = seedTrip();
  /** 가짜로 바꾸지 않은 바깥 요청. 하나라도 있으면 실패다 */
  const outside: string[] = [];
  const jimin = await enter(browser, trip, "지민", outside);
  const junho = await enter(browser, trip, "준호", outside);

  await test.step("서로 접속한 것을 본다", async () => {
    for (const page of [jimin, junho]) {
      const people = page.getByRole("list", { name: "접속 중인 사람" });
      await expect(people.getByRole("listitem")).toHaveCount(2);
    }
  });

  await test.step("지민이 숙소 링크 4개의 위치를 확인해 후보로 넣으면 준호 화면에 뜬다", async () => {
    await toggleLodging(junho);
    await expect(
      junho.getByRole("heading", { name: "숙소 후보 0곳" }),
    ).toBeVisible();

    await toggleLodging(jimin);
    await jimin.getByRole("button", { name: "숙소 링크 붙여넣기" }).click();
    const paste = jimin.getByRole("region", { name: "숙소 링크 붙여넣기" });
    await paste
      .getByRole("textbox", { name: /한 줄에 하나씩/ })
      .fill(LODGINGS.map((l) => `https://${l.host}/rooms/1`).join("\n"));
    await paste.getByRole("button", { name: "확인하기" }).click();

    for (const { host, query, name } of LODGINGS) {
      const row = paste.getByRole("listitem", { name: host });
      await expect(row).toContainText("장소 이름을 적어 주세요");
      await row
        .getByRole("searchbox", { name: `${host} 찾을 이름` })
        .fill(query);
      await row
        .getByRole("button", { name: `${host} 찾기`, exact: true })
        .click();
      if (name === PIER_HOTEL.name) {
        // 여러 곳이 나오면 사람이 고른다.
        await expect(row).toContainText("2곳이 나왔어요. 하나를 골라 주세요.");
        await row.getByRole("radio", { name }).check();
      } else {
        await expect(row).toContainText("찾았어요.");
      }
      await expect(
        row.getByRole("checkbox", { name: `${host} 넣기` }),
      ).toBeChecked();
    }
    await paste.getByRole("button", { name: "4곳을 후보에 추가" }).click();

    for (const { name } of LODGINGS) {
      await expect(lodgingRow(junho, name)).toContainText("지민이 올림");
    }
    await toggleLodging(jimin);
    for (const { name } of LODGINGS) {
      await expect(lodgingRow(jimin, name)).toBeVisible();
    }
  });

  await test.step("1박 가격을 둘이 나눠 적고 서로 본다", async () => {
    for (const [index, { name, price, shownPrice }] of LODGINGS.entries()) {
      const [writer, reader] =
        index % 2 === 0 ? [jimin, junho] : [junho, jimin];
      await priceField(writer, name).fill(price);
      await priceField(writer, name).press("Enter");
      await expect(priceField(reader, name)).toHaveValue(shownPrice);
    }
  });

  await test.step("둘 다 투표하고 같은 1위를 본다", async () => {
    await vote(jimin, WAVE_HOTEL.name);
    await vote(jimin, WINNER);
    await vote(junho, WINNER);
    for (const page of [jimin, junho]) {
      await expect(page.getByText(`${WINNER}가 2표로 1등이에요`)).toBeVisible();
    }
  });

  await test.step("준호가 득표 1위를 모든 밤에 확정한다", async () => {
    await junho.getByRole("button", { name: "이 숙소로 확정" }).click();
    const picker = junho.getByRole("group", {
      name: `${WINNER}에서 묵을 밤을 골라요`,
    });
    // 2박이고, 모든 밤이 처음부터 골라져 있다.
    await expect(picker.getByRole("checkbox")).toHaveCount(2);
    await expect(picker.getByRole("checkbox", { checked: true })).toHaveCount(
      2,
    );
    await picker.getByRole("button", { name: "확정", exact: true }).click();
  });

  for (const [who, page] of [
    ["지민", jimin],
    ["준호", junho],
  ] as const) {
    await test.step(`${who} 화면에서 뽑힌 숙소는 동선에 들어가고 나머지는 탈락이다`, async () => {
      await expect(lodgingRow(page, WINNER)).toContainText("1·2박째 숙소");
      await expect(lodgingRow(page, WINNER)).not.toContainText("탈락");
      for (const name of LOSERS) {
        await expect(lodgingRow(page, name)).toContainText("탈락");
      }

      const day1 = await openDay(page, 1);
      await expect(day1.last()).toContainText(WINNER);
      await expect(day1.last()).toContainText("숙소에서 묵어요");
      // Day 2는 시작과 끝이 같은 숙소이고 장소가 없어서 숙소가 맨 앞에 한 번만 나온다.
      const day2 = await openDay(page, 2);
      await expect(day2.first()).toContainText(WINNER);
      const day3 = await openDay(page, 3);
      await expect(day3.first()).toContainText(WINNER);
      await expect(day3.first()).toContainText("숙소에서 출발");
    });
  }

  expect(outside).toEqual([]);
});

/** 새 브라우저 컨텍스트에서 초대 링크로 들어와 여행 문서를 맞출 때까지 기다린다 */
async function enter(
  browser: Browser,
  trip: SeededTrip,
  nickname: string,
  outside: string[],
): Promise<Page> {
  return test.step(`${nickname}: 초대 링크로 들어온다`, async () => {
    const context = await browser.newContext();
    await replaceOutside(context, outside);
    const page = await context.newPage();
    await page.goto(`/join/${trip.inviteCode}`);
    await page
      .getByRole("textbox", { name: "지도에 보일 이름" })
      .fill(nickname);
    await page.getByRole("button", { name: "편집자로 입장하기" }).click();
    await expect(page.getByRole("heading", { name: trip.title })).toBeVisible();
    await expect(page.getByRole("status", { name: "연결 상태" })).toHaveText(
      "실시간으로 연결됐어요",
    );
    return page;
  });
}

/** 바깥으로 나가는 요청을 막는다. 카카오 지도 SDK는 가짜를, 글꼴은 빈 CSS를 주고 나머지는 적어 둔다 */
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
      } else if (url.host === "fonts.googleapis.com") {
        await route.fulfill({ contentType: "text/css", body: "" });
      } else {
        outside.push(url.href);
        await route.abort();
      }
    },
  );
}

/** 아래 툴바의 `숙소`로 비교표를 연다. 열려 있으면 닫힌다 */
async function toggleLodging(page: Page): Promise<void> {
  await page
    .getByRole("toolbar", { name: "편집" })
    .getByRole("button", { name: "숙소", exact: true })
    .click();
}

/** 비교표에서 그 숙소의 줄 */
function lodgingRow(page: Page, name: string): Locator {
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
}

function priceField(page: Page, name: string): Locator {
  return page.getByRole("textbox", { name: `${name} 1박 가격` });
}

async function vote(page: Page, name: string): Promise<void> {
  const row = lodgingRow(page, name);
  await row
    .getByRole("button", { name: `${name}에 투표`, exact: true })
    .click();
  await expect(
    row.getByRole("button", { name: `${name}에 투표함`, exact: true }),
  ).toBeVisible();
}

/** Day 탭을 열고 그 동선의 줄을 돌려준다 */
async function openDay(page: Page, day: number): Promise<Locator> {
  await page.getByRole("tab", { name: `Day ${day}` }).click();
  return page
    .getByRole("list", { name: `Day ${day} 동선` })
    .getByRole("listitem");
}
