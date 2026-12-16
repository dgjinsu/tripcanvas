import { useCallback, useSyncExternalStore } from "react";
import { msUntilNextSeoulDay, seoulDate } from "./todayViews";

/**
 * 한국 시각의 오늘 날짜. 켜 둔 채 자정이 지나거나 화면으로 돌아오면 다시 계산한다.
 * 휴대폰은 화면을 끄면 타이머가 멈춘다. 그래서 돌아올 때도 본다.
 * `now`는 렌더마다 같은 함수여야 한다. 테스트에서 바꿔 끼운다.
 */
export function useToday(now: () => number): string {
  const subscribe = useCallback(
    (listener: () => void) => {
      let timer: ReturnType<typeof setTimeout>;
      const wait = () => {
        timer = setTimeout(() => {
          listener();
          wait();
        }, msUntilNextSeoulDay(now()));
      };
      const onVisible = () => {
        if (document.visibilityState === "visible") {
          clearTimeout(timer);
          listener();
          wait();
        }
      };
      wait();
      document.addEventListener("visibilitychange", onVisible);
      return () => {
        clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisible);
      };
    },
    [now],
  );
  return useSyncExternalStore(subscribe, () => seoulDate(now()));
}
