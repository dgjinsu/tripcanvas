import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  devices,
  expect,
  test,
  type Browser,
  type CDPSession,
  type Page,
} from "@playwright/test";
import { startCrowd, type Crowd } from "./bots";
import {
  frames,
  installProbe,
  interaction,
  mainThread,
  median,
  medianFrames,
} from "./probe";
import {
  BOT_COUNT,
  FAKE_MAP,
  PIN_COUNT,
  REPEAT,
  RESULT_NAME,
  WEB_MODE,
} from "./settings";
import { seedPerfTrip, type PerfTrip } from "./trip";

// 핀 300개, 접속 10대로 여행 화면을 잰다(docs/product.md의 품질 기준).
// 숫자만 적는다. 느려도 실패하지 않는다.

const RESULTS = fileURLToPath(new URL("results/", import.meta.url));
const FRAME_MS = 16;

const results: Record<string, unknown> = {
  at: new Date().toISOString(),
  web: WEB_MODE,
  map: FAKE_MAP ? "fake" : "kakao",
  pins: PIN_COUNT,
  devices: BOT_COUNT + 1,
  repeat: REPEAT,
};

let trip: PerfTrip;
let crowd: Crowd;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  trip = seedPerfTrip();
  crowd = await startCrowd(trip);
});

test.afterAll(() => {
  crowd.leave();
  mkdirSync(RESULTS, { recursive: true });
  const file = `${RESULTS}${RESULT_NAME}.json`;
  writeFileSync(file, `${JSON.stringify(results, null, 2)}\n`);
  console.log(`결과: ${file}`);
});

test.afterEach(() => {
  crowd.setCursors(false);
  crowd.setEdits(false);
  crowd.setDragging(false);
});

function record(name: string, value: unknown): void {
  results[name] = value;
  console.log(`${name}: ${JSON.stringify(value)}`);
}

interface Opened {
  page: Page;
  cdp: CDPSession;
  close: () => Promise<void>;
}

/** 저장본이 없는 새 브라우저로 여행을 열고 핀이 모두 보일 때까지 기다린다 */
async function open(browser: Browser, device: Device): Promise<Opened> {
  const context = await browser.newContext(device.context);
  const me = trip.members[0]!;
  await context.addInitScript(
    ([key, token]) => localStorage.setItem(key!, token!),
    [`tripcanvas.token.${trip.id}`, me.token],
  );
  if (FAKE_MAP) {
    await context.route("https://dapi.kakao.com/v2/maps/sdk.js*", (route) =>
      route.fulfill({
        contentType: "text/javascript",
        path: fileURLToPath(
          new URL("../e2e/fakes/kakaoMapSdk.js", import.meta.url),
        ),
      }),
    );
  }
  const page = await context.newPage();
  await installProbe(page, PIN_COUNT);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: device.slowdown });
  await page.goto(`/trips/${trip.id}`);
  await page.waitForFunction(() => window.__perf.open.allPins !== null, null, {
    timeout: 120_000,
  });
  // 타일과 글꼴이 마저 들어오게 둔다.
  await page.waitForTimeout(1500);
  return { page, cdp, close: () => context.close() };
}

interface Device {
  name: string;
  slowdown: number;
  touch: boolean;
  context: Parameters<Browser["newContext"]>[0];
}

const DESKTOP: Device = {
  name: "desktop",
  slowdown: 1,
  touch: false,
  context: { viewport: { width: 1440, height: 900 } },
};

/** 재는 컴퓨터(i7-14700K)보다 느린 노트북을 흉내 낸다 */
const LAPTOP: Device = { ...DESKTOP, name: "laptop", slowdown: 4 };

const PHONE: Device = {
  name: "phone",
  slowdown: 6,
  touch: true,
  context: devices["Pixel 7"],
};

for (const device of [DESKTOP, LAPTOP, PHONE]) {
  test(`${device.name}: 여행 열기`, async ({ browser }) => {
    const first: number[] = [];
    const all: number[] = [];
    const work: number[] = [];
    crowd.setCursors(true);
    for (let i = 0; i < REPEAT; i += 1) {
      const { page, cdp, close } = await open(browser, device);
      const opened = await page.evaluate(() => window.__perf.open);
      first.push(opened.firstPin!);
      all.push(opened.allPins!);
      work.push((await mainThread(cdp)).task * 1000);
      if (i === 0) {
        await page.screenshot({ path: `${RESULTS}${device.name}-open.png` });
      }
      await close();
    }
    record(`${device.name}.open`, {
      firstPinMs: Math.round(median(first)),
      allPinsMs: Math.round(median(all)),
      mainThreadMs: Math.round(median(work)),
    });
  });

  test(`${device.name}: 지도`, async ({ browser }) => {
    const { page, cdp, close } = await open(browser, device);
    const runs = async (action: () => Promise<void>) => {
      const list = [];
      for (let i = 0; i < REPEAT; i += 1) {
        list.push(await frames(page, cdp, action));
        await page.waitForTimeout(500);
      }
      return medianFrames(list);
    };
    const rest = () => page.waitForTimeout(3000);

    record(`${device.name}.idle`, await runs(rest));
    record(`${device.name}.panAlone`, await runs(() => pan(page, cdp, device)));
    crowd.setCursors(true);
    record(`${device.name}.cursors`, await runs(rest));
    crowd.setEdits(true);
    record(`${device.name}.crowd`, await runs(rest));
    record(`${device.name}.pan`, await runs(() => pan(page, cdp, device)));
    record(`${device.name}.zoom`, await runs(() => zoom(page, cdp, device)));
    await page.screenshot({ path: `${RESULTS}${device.name}-map.png` });
    crowd.setDragging(true);
    record(`${device.name}.remoteDrag`, await runs(rest));
    await close();
  });

  test(`${device.name}: 남의 변경`, async ({ browser }) => {
    const { page, cdp, close } = await open(browser, device);
    record(`${device.name}.renameMs`, await changeCost(page, cdp, "rename"));
    record(`${device.name}.voteMs`, await changeCost(page, cdp, "vote"));
    record(
      `${device.name}.renameMsCandidates`,
      await withCandidates(page, device, () => changeCost(page, cdp, "rename")),
    );
    crowd.setCursors(true);
    crowd.setEdits(true);
    record(`${device.name}.latency`, await latency(page));
    await close();
  });

  test(`${device.name}: 열기와 끌기`, async ({ browser }) => {
    const { page, cdp, close } = await open(browser, device);
    crowd.setCursors(true);
    const tab = (name: RegExp) => page.getByRole("tab", { name });
    const click = async (
      name: string,
      press: () => Promise<void>,
      undo: () => Promise<void>,
    ) => {
      const times: number[] = [];
      for (let i = 0; i < REPEAT; i += 1) {
        times.push(await interaction(page, press));
        await undo();
        await page.waitForTimeout(400);
      }
      record(`${device.name}.${name}`, median(times));
    };
    if (device.touch) {
      await page.getByRole("button", { name: /펼치기/ }).click();
      await page.waitForTimeout(500);
    }
    await click(
      "openCandidatesMs",
      () => tab(/^후보/).click(),
      () => tab(/^Day 1/).click(),
    );
    const toolbar = page.getByRole("toolbar", { name: "편집" });
    const lodging = () =>
      toolbar.getByRole("button", { name: "숙소", exact: true }).click();
    if (device.touch) {
      await page.getByRole("button", { name: /접기/ }).click();
      await page.waitForTimeout(500);
      await click("openLodgingMs", lodging, () =>
        page.getByRole("button", { name: "닫기" }).first().click(),
      );
      await close();
      return;
    }
    await click("openLodgingMs", lodging, lodging);
    await click(
      "selectPinMs",
      () =>
        page
          .getByRole("tabpanel")
          .getByRole("listitem")
          .getByRole("button")
          .nth(1)
          .click(),
      () => page.keyboard.press("Escape"),
    );

    crowd.setEdits(true);
    const drags = async (name: string, action: () => Promise<void>) => {
      const list = [];
      for (let i = 0; i < REPEAT; i += 1) {
        list.push(await frames(page, cdp, action));
        await page.waitForTimeout(300);
      }
      record(`${device.name}.${name}`, medianFrames(list));
    };
    await tab(/^Day 1/).click();
    await drags("dragRoute", () =>
      dragOver(page, page.locator(".trip-card [data-grip]").nth(2), 0, 260),
    );
    await page.screenshot({ path: `${RESULTS}${device.name}-route.png` });
    const toBoard = () =>
      toolbar.getByRole("button", { name: "보드 보기" }).click();
    const toMap = () =>
      toolbar.getByRole("button", { name: "지도 보기" }).click();
    await click("openBoardMs", toBoard, toMap);
    await toBoard();
    await drags("dragBoard", () =>
      dragOver(
        page,
        page.locator(".board-candidates [data-grip]").nth(2),
        900,
        200,
      ),
    );
    await page.screenshot({ path: `${RESULTS}${device.name}-board.png` });
    await close();
  });
}

/** 후보 탭을 연 채 재고 Day 1로 돌아온다 */
async function withCandidates<T>(
  page: Page,
  device: Device,
  measure: () => Promise<T>,
): Promise<T> {
  if (device.touch) {
    await page.getByRole("button", { name: /펼치기/ }).click();
  }
  await page.getByRole("tab", { name: /^후보/ }).click();
  await page.waitForTimeout(500);
  const result = await measure();
  return result;
}

/** 변경 하나에 메인 스레드가 일하는 시간(ms). 가만히 있을 때 일한 시간을 뺀다 */
async function changeCost(
  page: Page,
  cdp: CDPSession,
  kind: "rename" | "vote",
): Promise<number> {
  const CHANGES = 20;
  const GAP_MS = 150;
  const costs: number[] = [];
  const series = Date.now();
  for (let run = 0; run < REPEAT; run += 1) {
    const idleFrom = await mainThread(cdp);
    await page.waitForTimeout(1000);
    const idleTo = await mainThread(cdp);
    const idle = (idleTo.task - idleFrom.task) / (idleTo.at - idleFrom.at);
    const from = await mainThread(cdp);
    for (let i = 0; i < CHANGES; i += 1) {
      if (kind === "rename") {
        crowd.rename(
          crowd.pins.dropped[(i + 1) * 3]!,
          `바뀐 이름 ${series}-${run}-${i}`,
        );
      } else {
        crowd.toggleVote(crowd.pins.candidates[i]!);
      }
      await page.waitForTimeout(GAP_MS);
    }
    const to = await mainThread(cdp);
    costs.push(
      (1000 * (to.task - from.task - idle * (to.at - from.at))) / CHANGES,
    );
  }
  return Math.round(median(costs) * 10) / 10;
}

/** 남이 쓴 때부터 내 화면에 그려질 때까지(ms). 같은 컴퓨터라 시계가 같다 */
async function latency(page: Page) {
  const times: number[] = [];
  for (let i = 0; i < 30; i += 1) {
    const name = `지연 재기 ${Date.now()}-${i}`;
    await page.evaluate((text) => window.__perf.watch(text), name);
    const wrote = crowd.rename(crowd.pins.stops[1]!, name);
    const seen = await page.waitForFunction(
      (text) => window.__perf.seen[text],
      name,
      { timeout: 10_000 },
    );
    times.push((await seen.jsonValue())! - wrote);
    await page.waitForTimeout(137);
  }
  const sorted = times.toSorted((a, b) => a - b);
  return {
    p50: median(times),
    p95: sorted[Math.floor(sorted.length * 0.95)],
    max: sorted.at(-1),
  };
}

/** 핀도 카드도 없는 지도 자리. 여기를 눌러야 지도가 끌린다 */
async function emptySpot(page: Page): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate(() => {
    const free = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y);
      return Boolean(
        hit?.closest(".map-box") && !hit.closest(".map-pin, button, a"),
      );
    };
    const cx = innerWidth * 0.6;
    const cy = innerHeight * 0.4;
    for (let r = 0; r < 300; r += 7) {
      for (let a = 0; a < 6.28; a += 0.4) {
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (free(x, y)) {
          return { x, y };
        }
      }
    }
    return null;
  });
  expect(spot, "지도의 빈 자리").not.toBeNull();
  return spot!;
}

/** 지도를 2초 남짓 이리저리 끈다. 제자리로 돌아온다 */
async function pan(page: Page, cdp: CDPSession, device: Device): Promise<void> {
  const { x, y } = await emptySpot(page);
  const path = Array.from({ length: 120 }, (_, i) => {
    const angle = (i / 120) * Math.PI * 4;
    return { x: x - Math.sin(angle) * 120, y: y - Math.sin(angle / 2) * 90 };
  });
  if (device.touch) {
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      at?: object,
    ) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: at ? [at as { x: number; y: number }] : [],
      });
    await touch("touchStart", { x, y });
    await paced(path, (at) => touch("touchMove", at));
    await touch("touchEnd");
    return;
  }
  await page.mouse.move(x, y);
  await page.mouse.down();
  await paced(path, (at) => page.mouse.move(at.x, at.y));
  await page.mouse.up();
}

/** 세 번 확대하고 세 번 축소한다 */
async function zoom(
  page: Page,
  cdp: CDPSession,
  device: Device,
): Promise<void> {
  const { x, y } = await emptySpot(page);
  const steps = [1, 1, 1, -1, -1, -1];
  if (!device.touch) {
    await page.mouse.move(x, y);
  }
  for (const step of steps) {
    if (device.touch) {
      const from = step > 0 ? 30 : 110;
      const to = step > 0 ? 110 : 30;
      const fingers = (gap: number) => [
        { x: x - gap, y, id: 1 },
        { x: x + gap, y, id: 2 },
      ];
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: fingers(from),
      });
      await paced(
        Array.from(
          { length: 15 },
          (_, i) => from + ((to - from) * (i + 1)) / 15,
        ),
        (gap) =>
          cdp.send("Input.dispatchTouchEvent", {
            type: "touchMove",
            touchPoints: fingers(gap),
          }),
      );
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    } else {
      await page.mouse.wheel(0, step > 0 ? -120 : 120);
    }
    await page.waitForTimeout(500);
  }
}

/** 손잡이를 잡고 2초 남짓 이 폭만큼 오간 뒤 Esc로 그만둔다. 문서는 바뀌지 않는다 */
async function dragOver(
  page: Page,
  grip: ReturnType<Page["locator"]>,
  width: number,
  height: number,
): Promise<void> {
  await grip.scrollIntoViewIfNeeded();
  const box = (await grip.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await paced(
    Array.from({ length: 120 }, (_, i) => {
      const t = Math.abs(Math.sin((i / 120) * Math.PI * 2));
      return { x: x + t * width, y: y + t * height };
    }),
    (at) => page.mouse.move(at.x, at.y),
  );
  await page.keyboard.press("Escape");
  await page.mouse.up();
}

/** 60Hz 화면의 포인터처럼 한 프레임에 하나씩 보낸다. 화면이 밀리면 그만큼 늦어진다 */
async function paced<T>(
  items: readonly T[],
  send: (item: T) => Promise<unknown>,
): Promise<void> {
  for (const item of items) {
    const next = Date.now() + FRAME_MS;
    await send(item);
    const wait = next - Date.now();
    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}
