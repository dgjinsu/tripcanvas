import type { Place, PlaceSearchResult } from "../api/endpoints";

// src/places 테스트가 함께 쓰는 값이다.

export function place(placeId: string, name = `장소 ${placeId}`): Place {
  return {
    placeId,
    name,
    category: "음식점 > 한식",
    address: "부산 해운대구 중동 1",
    roadAddress: null,
    phone: null,
    lat: 35.16,
    lng: 129.16,
    placeUrl: `http://place.map.kakao.com/${placeId}`,
  };
}

export function searchUrl(query: string, page: number): string {
  return `/api/places/search?${new URLSearchParams({ query, page: String(page) })}`;
}

/** `fakeFetch`의 키. */
export function searchRoute(query: string, page: number): string {
  return `GET ${searchUrl(query, page)}`;
}

export function page(places: Place[], isEnd: boolean) {
  return { status: 200, body: { places, isEnd } satisfies PlaceSearchResult };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export interface PendingSearch extends Deferred<PlaceSearchResult> {
  query: string;
  page: number;
}

/** 응답을 테스트가 직접 정하는 검색. 순서와 동시 실행 수를 시험할 때 쓴다. */
export function controlledSearch() {
  const calls: PendingSearch[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  return {
    calls,
    get inFlight() {
      return inFlight;
    },
    get maxInFlight() {
      return maxInFlight;
    },
    searchPlaces(query: string, page: number): Promise<PlaceSearchResult> {
      const call = { ...deferred<PlaceSearchResult>(), query, page };
      calls.push(call);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return call.promise.finally(() => {
        inFlight--;
      });
    },
  };
}

/** 이미 끝난 Promise의 후속 처리가 모두 돌 때까지 기다린다. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}
