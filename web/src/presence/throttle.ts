// 보내기 간격 제한(결정 0011). M1 데모에서 옮겨 왔다.

export interface Throttled<A extends unknown[]> {
  (...args: A): void;
  /** 기다리는 값을 버린다 */
  cancel(): void;
}

/**
 * 첫 호출은 바로 부르고, 그 뒤로는 intervalMs마다 한 번만 부른다.
 * 구간 안에 들어온 마지막 값은 버리지 않고 구간 끝에 부른다. 커서가 멈춘 자리가 정확히 전해져야 한다.
 */
export function throttle<A extends unknown[]>(
  intervalMs: number,
  fn: (...args: A) => void,
  now: () => number = () => performance.now(),
): Throttled<A> {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;

  const run = (args: A) => {
    last = now();
    fn(...args);
  };

  const call = (...args: A) => {
    const wait = intervalMs - (now() - last);
    if (wait <= 0 && timer === null) {
      run(args);
      return;
    }
    pending = args;
    timer ??= setTimeout(
      () => {
        timer = null;
        if (pending) {
          const next = pending;
          pending = null;
          run(next);
        }
      },
      Math.max(wait, 0),
    );
  };

  call.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = null;
    pending = null;
  };

  return call;
}
