import { useCallback, useSyncExternalStore } from "react";
import { msUntilNextDay, zonedDate } from "../trip/timeZones";

/**
 * 여행지 시간대의 오늘 날짜(결정 0049, 0095). 켜 둔 채 그곳의 자정이 지나거나 화면으로 돌아오면 다시 계산한다.
 * 여름 시간이 바뀌는 날도 그날의 길이로 기다린다.
 * 휴대폰은 화면을 끄면 타이머가 멈춘다. 그래서 돌아올 때도 본다.
 * `now`는 렌더마다 같은 함수여야 한다. 테스트에서 바꿔 끼운다.
 */
export function useToday(now: () => number, zone: string): string {
  const subscribe = useCallback(
    (listener: () => void) => {
      let timer: ReturnType<typeof setTimeout>;
      const wait = () => {
        timer = setTimeout(
          () => {
            listener();
            wait();
          },
          msUntilNextDay(now(), zone),
        );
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
    [now, zone],
  );
  return useSyncExternalStore(subscribe, () => zonedDate(now(), zone));
}
