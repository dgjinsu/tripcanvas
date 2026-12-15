// 여행 정보 다시 받기(결정 0033). 고친 기기의 알림, 화면 복귀, 다시 연결 때 부른다.
// - 몇 초에 한 번으로 묶는다. 접속 상태는 서버가 검사하지 않아 알림이 아주 잦을 수 있다.
// - 마지막으로 보낸 요청의 응답만 쓴다. 늦게 온 옛 응답이 새 값을 덮지 않는다.
// - 내가 저장한 결과를 받으면 그 전에 보낸 요청의 응답을 버린다.

export interface TripRefresher<T> {
  /** 다시 받아 달라고 한다. 묶는 시간 안이면 그 시간이 끝날 때 한 번 받는다 */
  request(): void;
  /** 내가 저장한 결과. 바로 쓰고, 그 전에 보낸 요청의 응답은 버린다 */
  saved(value: T): void;
  dispose(): void;
}

export interface TripRefresherOptions<T> {
  load: () => Promise<T>;
  apply: (value: T) => void;
  onError?: (error: unknown) => void;
  /** 두 번 받는 사이의 최소 간격(밀리초) */
  minGapMs?: number;
  now?: () => number;
  setTimer?: (run: () => void, ms: number) => unknown;
  clearTimer?: (timer: unknown) => void;
}

export const REFRESH_MIN_GAP_MS = 2000;

export function createTripRefresher<T>({
  load,
  apply,
  onError = () => undefined,
  minGapMs = REFRESH_MIN_GAP_MS,
  now = Date.now,
  setTimer = (run, ms) => setTimeout(run, ms),
  clearTimer = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
}: TripRefresherOptions<T>): TripRefresher<T> {
  let latest = 0;
  let lastStart = -Infinity;
  let timer: unknown = null;
  let disposed = false;

  const start = () => {
    timer = null;
    lastStart = now();
    latest += 1;
    const mine = latest;
    load().then(
      (value) => {
        if (!disposed && mine === latest) {
          apply(value);
        }
      },
      (error: unknown) => {
        if (!disposed && mine === latest) {
          onError(error);
        }
      },
    );
  };

  return {
    request() {
      if (disposed || timer !== null) {
        return;
      }
      const wait = lastStart + minGapMs - now();
      if (wait <= 0) {
        start();
      } else {
        timer = setTimer(start, wait);
      }
    },
    saved(value) {
      if (disposed) {
        return;
      }
      latest += 1;
      apply(value);
    },
    dispose() {
      disposed = true;
      if (timer !== null) {
        clearTimer(timer);
        timer = null;
      }
    },
  };
}
