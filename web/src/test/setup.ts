import { afterEach, beforeAll, vi } from "vitest";

// 모든 테스트 파일보다 먼저 읽는 설정이다(vite.config.ts의 test.setupFiles).
// 아래는 화면 테스트(jsdom)에만 건다. 순수 함수 테스트는 React를 불러오지 않는다.

if (typeof document !== "undefined") {
  const { configure, getConfig } = await import("@testing-library/react");

  // React는 그린 결과를 DOM에 넣은 뒤, 그 그리기의 useEffect를 Scheduler의 다음 차례(setImmediate)에 돌린다.
  // findBy와 waitFor는 DOM이 맞으면 바로 끝나서, 부하가 걸리면 그 useEffect보다 테스트가 먼저 나아간다.
  // 그러면 효과가 거는 리스너, 문서 제목, 지도 그리기를 아직 못 본다.
  // 그래서 기다림이 끝나면 Scheduler에 한 차례를 넘겨 그 효과까지 돌게 한다.
  // 가짜 시계를 켠 테스트에서도 진짜로 넘기도록 불러올 때의 setImmediate를 잡아 둔다.
  const { setImmediate: realSetImmediate } = globalThis as unknown as {
    setImmediate: (run: () => void) => unknown;
  };
  const nextSchedulerTurn = () =>
    new Promise<void>((resolve) => void realSetImmediate(resolve));
  const base = getConfig();
  configure({
    asyncWrapper: (cb) =>
      base.asyncWrapper(async () => {
        const result: unknown = await cb();
        await nextSchedulerTurn();
        return result;
      }),
  });

  // 처음 그릴 때 받는 화면 코드(결정 0110)를 미리 받는다. 테스트 안에서 처음 받으면 findBy의 기다림을 넘긴다.
  // 테스트 파일이 가져온 모듈이 만든 조각만 받는다. 그래서 테스트 파일을 다 읽은 뒤인 beforeAll에서 부른다.
  // 전에는 테스트 파일을 읽을 때 가져오던 코드라 시간 제한이 없었다. 부하가 걸리면 10초를 넘으므로 넉넉히 준다.
  const { preloadChunks } = await import("../components/lazyChunk");
  beforeAll(preloadChunks, 120_000);

  // 한 파일 안의 테스트끼리 남기지 않는다. 파일마다 afterEach에서 cleanup()을 부른 뒤에 돈다.
  const title = document.title;
  afterEach(() => {
    document.title = title;
    localStorage.clear();
    sessionStorage.clear();
    vi.useRealTimers();
  });
}
