import { useCallback, useMemo, useSyncExternalStore } from "react";
import { msUntilRemainingChanges, remainingText } from "../trip/voteEnd";
import { passedCut } from "./voteEndViews";

/** setTimeout이 받는 가장 긴 기다림. 넘으면 바로 부른다 */
const MAX_WAIT = 2_147_000_000;
/** 타이머가 조금 일찍 깨도 지난 뒤에 보게 더 기다린다 */
const MARGIN = 20;

/**
 * 지켜보는 때가 올 때마다 `listener`를 부른다. 화면으로 돌아올 때도 부른다.
 * 휴대폰은 화면을 끄면 타이머가 멈춘다(useToday와 같다).
 */
function watch(listener: () => void, wait: () => number | null): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = () => {
    const ms = wait();
    if (ms === null) {
      return;
    }
    timer = setTimeout(
      () => {
        listener();
        arm();
      },
      Math.min(ms + MARGIN, MAX_WAIT),
    );
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") {
      clearTimeout(timer);
      listener();
      arm();
    }
  };
  arm();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/**
 * 지난 마감 가운데 가장 늦은 때(`passedCut`). 마감 시각이 지날 때만 값이 바뀐다(결정 0097).
 * 지도 화면 전체가 이 값을 보므로 남은 시간처럼 1분마다 바뀌는 값을 넣지 않는다.
 * `now`는 렌더마다 같은 함수여야 한다.
 */
export function useVoteCut(
  now: () => number,
  times: readonly number[],
): number {
  const key = times.join(",");
  const list = useMemo(
    () => (key === "" ? [] : key.split(",").map(Number)),
    [key],
  );
  const subscribe = useCallback(
    (listener: () => void) =>
      watch(listener, () => {
        const t = now();
        const next = list.find((time) => time > t);
        return next === undefined ? null : next - t;
      }),
    [now, list],
  );
  return useSyncExternalStore(subscribe, () => passedCut(list, now()));
}

/** `3시간 12분 남았어요`. 글이 바뀔 때만 다시 그린다 */
export function useRemainingText(now: () => number, endsAt: number): string {
  const subscribe = useCallback(
    (listener: () => void) =>
      watch(listener, () => msUntilRemainingChanges(endsAt - now())),
    [now, endsAt],
  );
  return useSyncExternalStore(subscribe, () => remainingText(endsAt - now()));
}
