import { lazy, type ComponentType, type LazyExoticComponent } from "react";

// 처음 그릴 때 코드를 받는 컴포넌트(결정 0110). 화면은 `ChunkLoader`로 그린다.

/** 코드 조각을 받지 못했다. 그리다 난 오류와 나눠서 이것만 안내한다 */
export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super("코드 조각을 받지 못했다", { cause });
  }
}

/** 만든 코드 조각 모두. 만든 차례다. 화면 시험과 개발 서버가 미리 받는다(`preloadChunks`) */
const chunks = new Set<{ preload: () => Promise<unknown> }>();

/**
 * 코드 조각 하나. 모듈에 하나만 만들어 두고 여러 번 그린다. 한 번 받으면 다시 받지 않는다.
 * React의 lazy는 실패를 기억한다. 받지 못했으면 `retry()`로 새로 만든다.
 */
export class LazyChunk<P extends object> {
  readonly #load: () => Promise<ComponentType<P>>;
  #pending: Promise<ComponentType<P>> | null = null;
  /** 받은 컴포넌트. 받기 전에는 null이다 */
  loaded: ComponentType<P> | null = null;
  /** 그릴 때 코드를 받는 컴포넌트. `Suspense` 안에 그린다 */
  Component: LazyExoticComponent<ComponentType<P>>;

  constructor(load: () => Promise<ComponentType<P>>) {
    this.#load = load;
    this.Component = this.#create();
    chunks.add(this);
  }

  /** 코드를 받는다. 받는 중이면 그 약속을 같이 쓴다. 받지 못하면 다음에 다시 받는다 */
  preload(): Promise<ComponentType<P>> {
    this.#pending ??= this.#load().then(
      (component) => {
        this.loaded = component;
        return component;
      },
      (error: unknown) => {
        this.#pending = null;
        throw new ChunkLoadError(error);
      },
    );
    return this.#pending;
  }

  #create(): LazyExoticComponent<ComponentType<P>> {
    return lazy(() =>
      this.preload().then((component) => ({ default: component })),
    );
  }

  retry(): void {
    this.Component = this.#create();
  }
}

/**
 * 지금까지 만든 코드 조각을 만든 차례로 하나씩 받는다. 받는 동안 새로 만든 조각도 받는다.
 * - 화면 시험이 그리기 전에 부른다(`test/setup.ts`). 시험 안에서 처음 받으면 `findBy`의 기다림을 넘긴다.
 * - 개발 서버가 CSS 차례를 빌드와 맞출 때 부른다(`devStyleOrder.ts`). 한꺼번에 받으면 CSS가 붙는 차례가 그때마다 다르다.
 */
export async function preloadChunks(): Promise<void> {
  for (const chunk of chunks) await chunk.preload();
}
