// 구간 이동 시간을 부르고 이 화면의 메모리에만 둔다(결정 0007, 0050). React 없이 쓴다.
// 하루에 부를 수 있는 횟수가 정해져 있다. 사람이 눌렀을 때(`request`)만 부른다.
import { ApiError } from "../api/client";
import type { TravelMode, TravelTime } from "../api/endpoints";
import { errorMessage } from "../api/errorMessages";
import type { LatLng } from "../geo/latLng";
import {
  isSamePoint,
  legKey,
  toLegTime,
  type LegTime,
  type TravelLeg,
} from "../trip/travelTime";
import type { Store } from "./stores";

/** 한 번에 함께 부르는 수. 화면 하나의 한도다 */
const CONCURRENCY = 3;

const UNKNOWN: LegTime = { kind: "unknown" };
const SAME: LegTime = { kind: "same" };

export interface TravelTimes {
  /** 고른 종류. Day를 바꿔도 이어진다 */
  mode: TravelMode;
  /** 물어본 구간만 있다. `legTime`으로 읽는다 */
  times: ReadonlyMap<string, LegTime>;
  /** 더 부를 수 없을 때의 안내. 다시 누르면 지운다 */
  notices: Readonly<Partial<Record<TravelMode, string>>>;
}

export interface TravelTimeStore extends Store<TravelTimes> {
  /** 물어볼 곳이 있는지. 없으면 화면이 이동 방법과 `이동 시간 보기`를 그리지 않는다(결정 0068) */
  readonly askable: boolean;
  /** 종류를 바꾼다. 부르지는 않는다 */
  setMode: (mode: TravelMode) => void;
  /** 고른 종류로 아직 모르거나 실패한 구간을 부른다. 사람이 누른 자리에서만 부른다 */
  request: (legs: readonly TravelLeg[]) => void;
  /** 차례를 기다리는 구간 가운데 여기(`legKey`) 없는 것을 뺀다 */
  keepWaiting: (keys: ReadonlySet<string>) => void;
}

export type FetchTravelTime = (
  mode: TravelMode,
  from: LatLng,
  to: LatLng,
) => Promise<TravelTime>;

const timeKey = (mode: TravelMode, leg: TravelLeg) => `${mode}|${legKey(leg)}`;

/** 고른 종류로 본 구간의 이동 시간 */
export function legTime(
  { mode, times }: Pick<TravelTimes, "mode" | "times">,
  leg: TravelLeg,
): LegTime {
  return isSamePoint(leg) ? SAME : (times.get(timeKey(mode, leg)) ?? UNKNOWN);
}

/** `fetchTime`이 null이면 묻지 않는다. 모든 구간이 모르는 구간으로 남는다 */
export function createTravelTimeStore(
  fetchTime: FetchTravelTime | null,
): TravelTimeStore {
  interface Job {
    key: string;
    mode: TravelMode;
    leg: TravelLeg;
  }
  const listeners = new Set<() => void>();
  let state: TravelTimes = {
    mode: "transit",
    times: new Map(),
    notices: {},
  };
  let waiting: Job[] = [];
  let running = 0;

  const change = (next: Partial<TravelTimes>) => {
    state = { ...state, ...next };
    for (const listener of listeners) {
      listener();
    }
  };

  /** 조건에 맞는 구간을 줄에서 빼고, 뺀 뒤의 값들을 돌려준다. 뺀 구간은 다시 모르는 구간이다 */
  const dropWaiting = (drop: (job: Job) => boolean) => {
    const times = new Map(state.times);
    waiting = waiting.filter((job) => {
      if (!drop(job)) {
        return true;
      }
      times.delete(job.key);
      return false;
    });
    return times;
  };

  const fail = ({ key, mode }: Job, error: unknown) => {
    const code = error instanceof ApiError ? error.code : null;
    if (code === "ROUTE_QUOTA_EXCEEDED") {
      // 하루 한도는 종류마다 따로다. 이 종류만 멈춘다.
      const times = dropWaiting((job) => job.mode === mode);
      times.delete(key);
      change({
        times,
        notices: { ...state.notices, [mode]: errorMessage(error) },
      });
      return;
    }
    // 호출 제한은 종류를 가리지 않는다. 이어 불러도 실패하므로 줄을 비운다.
    const limited = code === "TOO_MANY_REQUESTS";
    const times = dropWaiting(() => limited);
    times.set(key, { kind: "failed" });
    change({
      times,
      ...(limited
        ? { notices: { ...state.notices, [mode]: errorMessage(error) } }
        : {}),
    });
  };

  const run = async (job: Job, fetchTime: FetchTravelTime) => {
    try {
      const answer = await fetchTime(job.mode, job.leg.from, job.leg.to);
      const times = new Map(state.times);
      times.set(job.key, toLegTime(job.mode, answer));
      change({ times });
    } catch (error) {
      fail(job, error);
    } finally {
      running -= 1;
      pump();
    }
  };

  const pump = () => {
    while (fetchTime !== null && running < CONCURRENCY) {
      const job = waiting.shift();
      if (!job) {
        return;
      }
      running += 1;
      void run(job, fetchTime);
    }
  };

  return {
    askable: fetchTime !== null,
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setMode: (mode) => {
      if (mode !== state.mode) {
        change({ mode });
      }
    },
    request: (legs) => {
      if (fetchTime === null) {
        return;
      }
      const { mode } = state;
      const times = new Map(state.times);
      for (const leg of legs) {
        const key = timeKey(mode, leg);
        const { kind } = legTime({ mode, times }, leg);
        if (kind === "unknown" || kind === "failed") {
          times.set(key, { kind: "loading" });
          waiting.push({ key, mode, leg });
        }
      }
      const notices = { ...state.notices };
      delete notices[mode];
      change({ times, notices });
      pump();
    },
    keepWaiting: (keys) => {
      const gone = (job: Job) => !keys.has(legKey(job.leg));
      if (waiting.some(gone)) {
        change({ times: dropWaiting(gone) });
      }
    },
  };
}
