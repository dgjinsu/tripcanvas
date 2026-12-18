import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { pageFragment, seedPage } from "../collab/pinPage";
import { findPagePhotos } from "./pagePhotoFinder";
import {
  INITIAL_CONNECTION_STATE,
  type ConnectionState,
  type DocumentConnectOptions,
  type TripConnection,
} from "./tripConnection";

// 여행 기록(결정 0082)에 고를 사진을 핀 페이지마다 잠깐 이어 읽는다. 읽기만 한다.

const TRIP = "11111111-1111-4111-8111-111111111111";
const pin = (n: number) =>
  `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
const photo = (n: number) =>
  `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, "0")}`;

type Outcome = "photo" | "rejected" | "never" | "throws";

interface Opened {
  options: DocumentConnectOptions;
  doc: Y.Doc;
  destroyed: boolean;
}

/** 서버에 있는 페이지. 씨앗과 사진 블록 하나가 들어 있다 */
function serverPage(n: number): Uint8Array {
  const doc = new Y.Doc();
  seedPage(doc);
  const image = new Y.XmlElement("image");
  image.setAttribute("url", `/api/trips/${TRIP}/photos/${photo(n)}`);
  (pageFragment(doc).get(0) as Y.XmlElement).push([image]);
  return Y.encodeStateAsUpdate(doc);
}

/** 페이지마다 정한 결과를 다음 차례에 알리는 가짜 연결. 동시에 열린 수도 센다 */
function fakeConnect(outcome: (name: string) => Outcome) {
  const opened: Opened[] = [];
  let open = 0;
  let mostOpen = 0;
  const connect = (options: DocumentConnectOptions): TripConnection => {
    const result = outcome(options.name);
    if (result === "throws") {
      throw new Error("연결을 만들지 못했다");
    }
    const doc = new Y.Doc();
    options.prepare?.(doc);
    const record: Opened = { options, doc, destroyed: false };
    opened.push(record);
    open += 1;
    mostOpen = Math.max(mostOpen, open);
    const listeners = new Set<(state: ConnectionState) => void>();
    queueMicrotask(() => {
      if (result === "never") {
        return;
      }
      if (result === "photo") {
        Y.applyUpdate(doc, serverPage(Number(options.name.slice(-2))));
      }
      const state: ConnectionState = {
        ...INITIAL_CONNECTION_STATE,
        status: result === "photo" ? "synced" : "rejected",
      };
      listeners.forEach((listener) => listener(state));
    });
    return {
      doc,
      awareness: null,
      getState: () => INITIAL_CONNECTION_STATE,
      subscribe: (listener: (state: ConnectionState) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      reconnect: () => undefined,
      destroy: () => {
        if (!record.destroyed) {
          open -= 1;
        }
        record.destroyed = true;
      },
    };
  };
  return { connect, opened, mostOpen: () => mostOpen };
}

const base = { tripId: TRIP, token: "tok", url: "ws://x/realtime" };

describe("findPagePhotos", () => {
  it("핀마다 페이지를 열어 사진을 읽고 닫는다. 넘긴 차례로 돌려주고 읽지 못한 페이지는 따로 센다", async () => {
    const { connect, opened } = fakeConnect((name) =>
      name.endsWith("02") ? "rejected" : "photo",
    );

    const result = await findPagePhotos([pin(1), pin(2), pin(3), "not-uuid"], {
      ...base,
      connect,
    });

    expect([...result.found.entries()]).toEqual([
      [pin(1), [photo(1)]],
      [pin(3), [photo(3)]],
    ]);
    expect(result.failed).toEqual([pin(2)]);
    expect(opened.map((o) => o.options.name).sort()).toEqual(
      [1, 2, 3].map((n) => `page:${TRIP}:${pin(n)}`),
    );
    expect(opened.every((o) => o.destroyed)).toBe(true);
  });

  it("기기에 저장하지 않고 씨앗도 넣지 않는다. 이 기기 몫의 변경이 없어 서버에 보낼 것이 없다", async () => {
    const { connect, opened } = fakeConnect(() => "photo");

    await findPagePhotos([pin(1)], { ...base, connect });

    const [page] = opened;
    expect(page!.options.persistLocally).toBe(false);
    expect(page!.options.prepare).toBeUndefined();
    expect(
      Y.decodeStateVector(Y.encodeStateVector(page!.doc)),
    ).not.toHaveProperty(String(page!.doc.clientID));
  });

  it("한 번에 세 페이지까지만 연다", async () => {
    const { connect, mostOpen } = fakeConnect(() => "photo");

    const result = await findPagePhotos(
      Array.from({ length: 10 }, (_, i) => pin(i + 1)),
      { ...base, connect },
    );

    expect(result.found.size).toBe(10);
    expect(mostOpen()).toBe(3);
  });

  it("답이 없는 페이지는 기다리다 그만두고 읽지 못한 것으로 센다", async () => {
    vi.useFakeTimers();
    try {
      const { connect, opened } = fakeConnect(() => "never");
      const pending = findPagePhotos([pin(1)], {
        ...base,
        connect,
        waitMs: 1000,
      });
      await vi.advanceTimersByTimeAsync(1000);

      expect(await pending).toEqual({ found: new Map(), failed: [pin(1)] });
      expect(opened[0]!.destroyed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("연결을 만들다 던지면 그 페이지만 읽지 못한 것으로 센다", async () => {
    const { connect } = fakeConnect((name) =>
      name.endsWith("01") ? "throws" : "photo",
    );

    const result = await findPagePhotos([pin(1), pin(2)], { ...base, connect });

    expect(result.failed).toEqual([pin(1)]);
    expect([...result.found.keys()]).toEqual([pin(2)]);
  });

  it("멈추면 열린 연결을 닫고 남은 페이지는 열지 않는다", async () => {
    const { connect, opened } = fakeConnect(() => "never");
    const abort = new AbortController();
    const pending = findPagePhotos(
      Array.from({ length: 6 }, (_, i) => pin(i + 1)),
      { ...base, connect, signal: abort.signal },
    );
    await Promise.resolve();
    expect(opened).toHaveLength(3);

    abort.abort();
    const result = await pending;

    expect(opened).toHaveLength(3);
    expect(opened.every((o) => o.destroyed)).toBe(true);
    expect(result.failed).toHaveLength(6);
  });
});
