// 접속 상태(awareness)에 싣는 값. 문서에는 아무것도 쓰지 않는다.
export type Participant = { id: string; name: string; color: string };

/** 커서는 화면 픽셀이 아니라 위도·경도로 보낸다. t는 보낸 시각(지연 측정용) */
export type CursorState = { lat: number; lng: number; t: number } | null;

export type PresenceState = { user?: Participant; cursor?: CursorState };

/**
 * 첫 호출은 바로, 이후는 interval마다 한 번만 부른다.
 * 마지막 값은 버리지 않고 구간 끝에 보낸다. 커서가 멈춘 자리가 정확히 전해져야 한다.
 */
export function throttle<A extends unknown[]>(intervalMs: number, fn: (...args: A) => void) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;

  const run = (args: A) => {
    last = performance.now();
    fn(...args);
  };

  const call = (...args: A) => {
    const wait = intervalMs - (performance.now() - last);
    if (wait <= 0 && timer === null) {
      run(args);
      return;
    }
    pending = args;
    timer ??= setTimeout(() => {
      timer = null;
      if (pending) {
        const next = pending;
        pending = null;
        run(next);
      }
    }, Math.max(wait, 0));
  };

  call.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  return call;
}
