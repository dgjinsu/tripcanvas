// 해외 장소의 영업시간, 전화, 웹사이트를 여행 화면마다 모아 받는다(결정 0105).
// 받은 값은 이 화면의 메모리에만 둔다. 문서, 접속 상태, 기기 저장소에 쓰지 않는다.
// 한 번에 한 요청만 보낸다. API 서버가 Nominatim을 서버 전체에서 1초에 한 번까지 부른다.
import type { WorldPlaceDetails } from "../api/endpoints";

/** OSM id 1~50개의 값. 보낸 id 가운데 없는 장소는 빠질 수 있다 */
export type FetchPlaceDetails = (
  osmIds: readonly string[],
) => Promise<WorldPlaceDetails[]>;

export type PlaceDetailsState =
  | { status: "loading" }
  | { status: "ready"; details: WorldPlaceDetails }
  | { status: "failed" };

/** 한 번에 묻는 장소 수. API 서버가 받는 수와 같다 */
export const DETAILS_BATCH = 50;

export interface PlaceDetailsStore {
  /** 이 장소의 값을 받는다. 이미 받았거나 받는 중이면 아무것도 하지 않는다 */
  want: (osmId: string) => void;
  /** 받지 못한 장소를 다시 받는다 */
  retry: (osmId: string) => void;
  /** 지금 값. 같은 값이면 같은 객체를 돌려준다. 아직 바라지 않은 장소도 `loading`이다 */
  get: (osmId: string) => PlaceDetailsState;
  subscribe: (listener: () => void) => () => void;
}

const LOADING: PlaceDetailsState = { status: "loading" };
const FAILED: PlaceDetailsState = { status: "failed" };

/**
 * `schedule`은 모아 보낼 때를 정한다. 같은 렌더에서 바란 장소를 한 요청에 담는다.
 * 시험은 손으로 돌리는 함수를 넘긴다.
 */
export function createPlaceDetailsStore(
  fetchDetails: FetchPlaceDetails,
  schedule: (run: () => void) => void = (run) => setTimeout(run, 0),
): PlaceDetailsStore {
  const states = new Map<string, PlaceDetailsState>();
  const queue: string[] = [];
  const listeners = new Set<() => void>();
  let busy = false;
  let scheduled = false;

  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const flush = async () => {
    const osmIds = queue.splice(0, DETAILS_BATCH);
    busy = true;
    try {
      const found = new Map(
        (await fetchDetails(osmIds)).map((details) => [details.osmId, details]),
      );
      for (const osmId of osmIds) {
        states.set(osmId, {
          status: "ready",
          details: found.get(osmId) ?? {
            osmId,
            openingHours: null,
            phone: null,
            website: null,
          },
        });
      }
    } catch {
      for (const osmId of osmIds) {
        states.set(osmId, FAILED);
      }
    }
    busy = false;
    notify();
    kick();
  };

  function kick() {
    if (busy || scheduled || queue.length === 0) {
      return;
    }
    scheduled = true;
    schedule(() => {
      scheduled = false;
      if (!busy && queue.length > 0) {
        void flush();
      }
    });
  }

  const enqueue = (osmId: string) => {
    states.set(osmId, LOADING);
    queue.push(osmId);
    kick();
  };

  return {
    want: (osmId) => {
      if (!states.has(osmId)) {
        enqueue(osmId);
      }
    },
    retry: (osmId) => {
      if (states.get(osmId) === FAILED) {
        enqueue(osmId);
        notify();
      }
    },
    get: (osmId) => states.get(osmId) ?? LOADING,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
