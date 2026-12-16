import { isApiError } from "../api/client";
import type { KakaoPinRef } from "../places/placeResolver";

// 호출 제한(429, 결정 0045)에 걸린 카카오 핀을 시간이 지난 뒤 저절로 다시 찾는다.
// 서버는 1분에 몇 번씩만 다시 채워 준다. 한꺼번에 부르면 또 막히므로 하나씩 이어서 찾는다.

/** 핀 하나를 저절로 다시 찾는 횟수. 넘으면 사람이 "다시 찾기"를 누를 때까지 둔다 */
export const AUTO_RETRY_MAX = 3;
/** 서버가 기다릴 시간을 알려 주지 않았을 때 */
export const AUTO_RETRY_DEFAULT_MS = 30_000;
const AUTO_RETRY_LONGEST_MS = 3_600_000;

export interface LookupRetry {
  /** 실패했다. 429면 줄에 세운다. 다른 실패는 사람이 다시 찾는다 */
  failed(ref: KakaoPinRef, error: unknown): void;
  /** 그 장소를 찾았거나, 못 찾았거나, 실패했다. 줄의 다음 장소로 넘어간다 */
  settled(placeId: string): void;
  /** 사람이 바로 다시 찾는다. 줄에서 빼고 횟수를 처음부터 센다 */
  forget(placeId: string): void;
  /** 화면이 보고 있는지. 화면을 떠나면 예약을 지우고 돌아오면 이어서 한다 */
  setActive(active: boolean): void;
}

/**
 * @param find 장소 하나를 찾기 시작한다. 끝나면 `settled`가 불려야 한다
 * @param stillFailed 아직 실패한 채인지. 그사이 검색 결과로 찾았으면 부르지 않는다
 */
export function createLookupRetry(
  find: (ref: KakaoPinRef) => void,
  stillFailed: (placeId: string) => boolean,
): LookupRetry {
  /** 장소 id → 다시 찾을 핀. 넣은 순서대로 찾는다 */
  const waiting = new Map<string, KakaoPinRef>();
  const attempts = new Map<string, number>();
  let notBefore = 0;
  let current: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;

  const arm = () => {
    if (active && timer === null && current === null && waiting.size > 0) {
      timer = setTimeout(next, Math.max(0, notBefore - Date.now()));
    }
  };

  const next = () => {
    timer = null;
    // 기다리는 사이 다른 요청이 또 막혔으면 그때까지 더 기다린다.
    if (Date.now() >= notBefore) {
      for (const [placeId, ref] of waiting) {
        waiting.delete(placeId);
        if (stillFailed(placeId)) {
          current = placeId;
          attempts.set(placeId, (attempts.get(placeId) ?? 0) + 1);
          find(ref);
          break;
        }
      }
    }
    arm();
  };

  return {
    failed(ref, error) {
      if (!isApiError(error, 429)) {
        return;
      }
      const wait =
        error.retryAfter === null
          ? AUTO_RETRY_DEFAULT_MS
          : Math.min(error.retryAfter * 1000, AUTO_RETRY_LONGEST_MS);
      notBefore = Math.max(notBefore, Date.now() + wait);
      if ((attempts.get(ref.placeId) ?? 0) < AUTO_RETRY_MAX) {
        waiting.set(ref.placeId, ref);
      }
    },
    settled(placeId) {
      if (current === placeId) {
        current = null;
      }
      arm();
    },
    forget(placeId) {
      waiting.delete(placeId);
      attempts.delete(placeId);
    },
    setActive(on) {
      active = on;
      if (!on && timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      arm();
    },
  };
}
