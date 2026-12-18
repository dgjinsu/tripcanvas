import type * as Y from "yjs";
import { pagePhotoIds } from "../collab/pagePhotos";
import { pageDocumentName, realtimeUrl } from "../trip/links";
import {
  connectPage,
  type ConnectionState,
  type DocumentConnectOptions,
  type TripConnection,
} from "./tripConnection";

// 여행 기록(결정 0082)에 고를 사진을 핀 페이지에서 찾는다. 페이지마다 잠깐 이어 서버의 문서를 읽고 바로 끊는다.
// 읽기만 하는 연결이다(docs/realtime.md의 '핀 페이지').
// - 기기에 저장하지 않는다(persistLocally false).
// - 씨앗(seedPage)을 넣지 않는다. 넣으면 이 기기 몫의 변경이 생겨 서버에 아무도 열지 않은 페이지가 만들어진다.
// - 접속 상태에 participant를 보내지 않는다. 남의 화면에 "보는 중"으로 뜨지 않는다.

/** 한꺼번에 여는 페이지 수. 간 곳이 많아도 실시간 서버에 연결을 몰아 열지 않는다 */
const AT_ONCE = 3;
/** 페이지 하나를 기다리는 시간. 넘으면 그 페이지는 읽지 못한 것이다 */
const WAIT_MS = 8000;

export interface FindPagePhotosOptions {
  tripId: string;
  token: string;
  /** 다이얼로그를 닫으면 멈춘다. 열린 연결도 닫는다 */
  signal?: AbortSignal;
  /** 테스트가 바꿔 끼운다 */
  connect?: (options: DocumentConnectOptions) => TripConnection;
  url?: string;
  waitMs?: number;
}

export interface PagePhotoResult {
  /** 핀 id → 그 페이지의 사진 id. 사진이 없는 페이지는 빠진다. 넘긴 차례다 */
  found: Map<string, string[]>;
  /** 열지 못하거나 기다리다 그만둔 페이지의 핀 id. 사진이 없는 것과 다르다 */
  failed: string[];
}

/** 페이지 하나를 읽는다. 읽지 못했으면 null이다. 무슨 일이 있어도 연결을 닫는다 */
function readPage(
  connect: (options: DocumentConnectOptions) => TripConnection,
  name: string,
  {
    token,
    url,
    tripId,
    waitMs,
    signal,
  }: Required<
    Pick<FindPagePhotosOptions, "token" | "url" | "tripId" | "waitMs">
  > & { signal: AbortSignal | undefined },
): Promise<string[] | null> {
  return new Promise((resolve) => {
    let connection: TripConnection;
    try {
      connection = connect({ name, token, url, persistLocally: false });
    } catch {
      resolve(null);
      return;
    }
    let done = false;
    let unsubscribe = () => {};
    const finish = (doc: Y.Doc | null) => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      let ids: string[] | null = null;
      try {
        unsubscribe();
        ids = doc === null ? null : pagePhotoIds(doc, tripId);
      } catch {
        ids = null;
      } finally {
        connection.destroy();
        resolve(ids);
      }
    };
    const onAbort = () => finish(null);
    const timer = setTimeout(onAbort, waitMs);
    signal?.addEventListener("abort", onAbort);
    const onState = (state: ConnectionState) => {
      if (state.status === "synced") {
        finish(connection.doc);
      } else if (state.status === "rejected") {
        finish(null);
      }
    };
    unsubscribe = connection.subscribe(onState);
    onState(connection.getState());
  });
}

/**
 * 핀마다 그 페이지에 올린 이 여행의 사진 id.
 * 페이지를 열 수 없는 핀 id(소문자 UUID가 아닌 것)는 건너뛴다. 사진이 없는 것으로 본다.
 */
export async function findPagePhotos(
  pinIds: readonly string[],
  {
    tripId,
    token,
    signal,
    connect = connectPage,
    url = realtimeUrl(window.location),
    waitMs = WAIT_MS,
  }: FindPagePhotosOptions,
): Promise<PagePhotoResult> {
  const found = new Map<string, string[]>();
  const failed = new Set<string>();
  const queue = pinIds.filter((id) => pageDocumentName(tripId, id) !== null);
  const worker = async () => {
    for (let pinId = queue.shift(); pinId; pinId = queue.shift()) {
      if (signal?.aborted) {
        failed.add(pinId);
        continue;
      }
      const ids = await readPage(connect, pageDocumentName(tripId, pinId)!, {
        token,
        url,
        tripId,
        waitMs,
        signal,
      });
      if (ids === null) {
        failed.add(pinId);
      } else if (ids.length > 0) {
        found.set(pinId, ids);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  // 일을 나눈 차례가 아니라 넘긴 차례로 돌려준다
  return {
    found: new Map(
      pinIds.filter((id) => found.has(id)).map((id) => [id, found.get(id)!]),
    ),
    failed: pinIds.filter((id) => failed.has(id)),
  };
}
