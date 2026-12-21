import type { CDPSession, Page } from "@playwright/test";

// 브라우저 안팎에서 재는 도구. 화면 코드는 건드리지 않는다.

interface PageProbe {
  /** 처음 핀이 보인 때와 핀이 모두 보인 때. 주소를 연 때부터 센다(ms) */
  open: { firstPin: number | null; allPins: number | null };
  startFrames(): void;
  stopFrames(): { gaps: number[]; longTasks: number[] };
  startInteraction(): void;
  stopInteraction(): number;
  /** 이 글이 화면에 처음 나타난 시각(Date.now) */
  seen: Record<string, number>;
  watch(text: string): void;
}

declare global {
  interface Window {
    __perf: PageProbe;
  }
}

/** 화면이 뜨기 전에 심는다. `expectedPins`만큼 핀 요소가 생기면 다 보인 것으로 친다 */
export async function installProbe(
  page: Page,
  expectedPins: number,
): Promise<void> {
  await page.addInitScript((expected) => {
    const probe: PageProbe = {
      open: { firstPin: null, allPins: null },
      seen: {},
      startFrames: () => undefined,
      stopFrames: () => ({ gaps: [], longTasks: [] }),
      startInteraction: () => undefined,
      stopInteraction: () => 0,
      watch: () => undefined,
    };
    window.__perf = probe;

    const countPins = () => {
      // 묶인 후보(결정 0074)는 묶음의 숫자로 센다.
      let count = document.getElementsByClassName("map-pin").length;
      for (const cluster of document.getElementsByClassName("map-cluster")) {
        count += Number(cluster.textContent) || 0;
      }
      if (count > 0) {
        probe.open.firstPin ??= performance.now();
      }
      if (count >= expected) {
        probe.open.allPins = performance.now();
      } else {
        requestAnimationFrame(countPins);
      }
    };
    requestAnimationFrame(countPins);

    let gaps: number[] = [];
    let longTasks: number[] = [];
    let last = 0;
    let running = false;
    const tick = (time: number) => {
      if (!running) {
        return;
      }
      if (last > 0) {
        gaps.push(time - last);
      }
      last = time;
      requestAnimationFrame(tick);
    };
    new PerformanceObserver((list) => {
      if (running) {
        longTasks.push(...list.getEntries().map((entry) => entry.duration));
      }
    }).observe({ type: "longtask" });
    probe.startFrames = () => {
      gaps = [];
      longTasks = [];
      last = 0;
      running = true;
      requestAnimationFrame(tick);
    };
    probe.stopFrames = () => {
      running = false;
      return { gaps, longTasks };
    };

    // 누른 때부터 그 결과가 그려질 때까지(브라우저의 Event Timing). 8ms 단위다.
    let slowest = 0;
    const events = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        slowest = Math.max(slowest, entry.duration);
      }
    });
    events.observe({
      type: "event",
      durationThreshold: 16,
    } as PerformanceObserverInit);
    probe.startInteraction = () => {
      events.takeRecords();
      slowest = 0;
    };
    probe.stopInteraction = () => {
      for (const entry of events.takeRecords()) {
        slowest = Math.max(slowest, entry.duration);
      }
      return slowest;
    };

    const watched = new Set<string>();
    probe.watch = (text) => watched.add(text);
    new MutationObserver(() => {
      if (watched.size === 0) {
        return;
      }
      for (const label of document.getElementsByClassName("map-pin-label")) {
        const text = label.textContent;
        if (watched.delete(text)) {
          requestAnimationFrame(() => {
            probe.seen[text] = Date.now();
          });
        }
      }
    }).observe(document, { childList: true, subtree: true });
  }, expectedPins);
}

export interface FrameStats {
  /** 초당 프레임 */
  fps: number;
  /** 프레임 사이 간격(ms). 60Hz 화면은 16.7이 가장 좋다 */
  p95: number;
  max: number;
  /** 메인 스레드가 일한 시간의 비율(%) */
  busy: number;
  /** 50ms 넘게 막은 작업의 수와 가장 긴 것(ms) */
  longTasks: number;
  longest: number;
}

/** `action`을 하는 동안의 프레임과 메인 스레드 */
export async function frames(
  page: Page,
  cdp: CDPSession,
  action: () => Promise<void>,
): Promise<FrameStats> {
  const before = await mainThread(cdp);
  await page.evaluate(() => window.__perf.startFrames());
  await action();
  const { gaps, longTasks } = await page.evaluate(() =>
    window.__perf.stopFrames(),
  );
  const after = await mainThread(cdp);
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  const sorted = gaps.toSorted((a, b) => a - b);
  return {
    fps: total === 0 ? 0 : (gaps.length * 1000) / total,
    p95: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    max: sorted.at(-1) ?? 0,
    busy: (100 * (after.task - before.task)) / (after.at - before.at),
    longTasks: longTasks.length,
    longest: Math.max(0, ...longTasks),
  };
}

/** 누른 뒤 결과가 그려질 때까지(ms). 16ms보다 빠르면 0이다 */
export async function interaction(
  page: Page,
  action: () => Promise<void>,
): Promise<number> {
  await page.evaluate(() => window.__perf.startInteraction());
  await action();
  // Event Timing은 그린 다음에 온다.
  await page.waitForTimeout(600);
  return page.evaluate(() => window.__perf.stopInteraction());
}

/** 메인 스레드가 지금까지 일한 시간과 지금 시각(초) */
export async function mainThread(
  cdp: CDPSession,
): Promise<{ task: number; script: number; at: number }> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const value = (name: string) =>
    metrics.find((metric) => metric.name === name)?.value ?? 0;
  return {
    task: value("TaskDuration"),
    script: value("ScriptDuration"),
    at: value("Timestamp"),
  };
}

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? NaN;
}

/** 여러 번 잰 프레임 값마다 가운데 값 */
export function medianFrames(runs: readonly FrameStats[]): FrameStats {
  const of = (key: keyof FrameStats) =>
    Math.round(median(runs.map((run) => run[key])) * 10) / 10;
  return {
    fps: of("fps"),
    p95: of("p95"),
    max: of("max"),
    busy: of("busy"),
    longTasks: of("longTasks"),
    longest: of("longest"),
  };
}
