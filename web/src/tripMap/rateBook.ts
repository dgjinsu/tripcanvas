// 가계부의 오늘 기준 환율을 여행 화면의 메모리에 잠깐 둔다(결정 0094). React를 가져오지 않는다.
import type { ExchangeRate } from "../api/endpoints";
import { isRate } from "../collab/money";

/** 받은 값을 이만큼 다시 쓴다. API 서버도 한 시간 둔다 */
export const RATE_KEEP_MS = 60 * 60 * 1000;

export interface RateBook {
  /** 한 시간 안에 받은 값. 없으면 null이다. 폼을 열 때 기다리지 않고 바로 채운다 */
  peek: (currency: string) => ExchangeRate | null;
  /** 받는다. 같은 통화를 받는 중이면 그 약속을 같이 쓴다. 실패와 틀린 값은 던지고 두지 않는다 */
  get: (currency: string) => Promise<ExchangeRate>;
}

export function createRateBook(
  fetchRate: ((currency: string) => Promise<ExchangeRate>) | null,
  now: () => number = Date.now,
): RateBook {
  const kept = new Map<string, { rate: ExchangeRate; at: number }>();
  const pending = new Map<string, Promise<ExchangeRate>>();
  const peek = (currency: string) => {
    const found = kept.get(currency);
    return found !== undefined && now() - found.at < RATE_KEEP_MS
      ? found.rate
      : null;
  };
  return {
    peek,
    get: (currency) => {
      const found = peek(currency);
      if (found !== null) {
        return Promise.resolve(found);
      }
      if (fetchRate === null) {
        return Promise.reject(new Error("환율을 불러올 곳이 없다"));
      }
      let request = pending.get(currency);
      if (request === undefined) {
        request = fetchRate(currency)
          .then((rate) => {
            if (
              rate.currency !== currency ||
              !isRate(rate.rate) ||
              typeof rate.date !== "string"
            ) {
              throw new Error("약속과 다른 환율");
            }
            const value = {
              currency,
              rate: rate.rate,
              date: rate.date,
            };
            kept.set(currency, { rate: value, at: now() });
            return value;
          })
          .finally(() => pending.delete(currency));
        pending.set(currency, request);
      }
      return request;
    },
  };
}
