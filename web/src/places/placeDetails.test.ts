import { describe, expect, it } from "vitest";
import type { WorldPlaceDetails } from "../api/endpoints";
import { createPlaceDetailsStore, DETAILS_BATCH } from "./placeDetails";

/** 손으로 돌리는 모아 보내기. `run()`을 불러야 보낸다 */
function manualSchedule() {
  const waiting: (() => void)[] = [];
  return {
    schedule: (run: () => void) => {
      waiting.push(run);
    },
    run: () => {
      for (const run of waiting.splice(0)) {
        run();
      }
    },
    pending: () => waiting.length,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const eiffel: WorldPlaceDetails = {
  osmId: "way/5013364",
  openingHours: "09:30-23:45",
  phone: null,
  website: "https://www.toureiffel.paris/",
};

describe("해외 장소의 영업시간 저장소", () => {
  it("같은 차례에 바란 장소를 한 번에 묻고, 없는 장소는 빈 값으로 둔다", async () => {
    const calls: (readonly string[])[] = [];
    const timer = manualSchedule();
    const store = createPlaceDetailsStore((ids) => {
      calls.push(ids);
      return Promise.resolve([eiffel]);
    }, timer.schedule);
    let notified = 0;
    store.subscribe(() => (notified += 1));

    store.want("way/5013364");
    store.want("node/7");
    store.want("way/5013364");
    expect(store.get("way/5013364")).toEqual({ status: "loading" });
    expect(timer.pending()).toBe(1);

    timer.run();
    await flush();

    expect(calls).toEqual([["way/5013364", "node/7"]]);
    expect(store.get("way/5013364")).toEqual({
      status: "ready",
      details: eiffel,
    });
    expect(store.get("node/7")).toEqual({
      status: "ready",
      details: {
        osmId: "node/7",
        openingHours: null,
        phone: null,
        website: null,
      },
    });
    expect(notified).toBe(1);
    // 받은 장소는 다시 묻지 않는다. 같은 값은 같은 객체다.
    const before = store.get("way/5013364");
    store.want("way/5013364");
    expect(timer.pending()).toBe(0);
    expect(store.get("way/5013364")).toBe(before);
  });

  it("한 번에 한 요청만 보내고, 50곳씩 나눠 묻는다", async () => {
    const calls: (readonly string[])[] = [];
    const replies: ReturnType<typeof deferred<WorldPlaceDetails[]>>[] = [];
    const timer = manualSchedule();
    const store = createPlaceDetailsStore((ids) => {
      calls.push(ids);
      const reply = deferred<WorldPlaceDetails[]>();
      replies.push(reply);
      return reply.promise;
    }, timer.schedule);

    for (let i = 1; i <= DETAILS_BATCH + 1; i += 1) {
      store.want(`node/${i}`);
    }
    timer.run();
    expect(calls.map((ids) => ids.length)).toEqual([DETAILS_BATCH]);
    // 받는 동안 바란 장소는 기다린다.
    store.want("node/999");
    timer.run();
    expect(calls).toHaveLength(1);

    replies[0]?.resolve([]);
    await flush();
    timer.run();
    expect(calls[1]).toEqual(["node/51", "node/999"]);
  });

  it("실패하면 failed이고, 다시 받기를 누르면 그 장소만 다시 묻는다", async () => {
    const calls: (readonly string[])[] = [];
    let fail = true;
    const timer = manualSchedule();
    const store = createPlaceDetailsStore((ids) => {
      calls.push(ids);
      if (fail) {
        return Promise.reject(new Error("502"));
      }
      return Promise.resolve([eiffel]);
    }, timer.schedule);

    store.want("way/5013364");
    store.want("node/7");
    timer.run();
    await flush();
    expect(store.get("way/5013364")).toEqual({ status: "failed" });

    // 실패한 장소를 바라기만 해서는 다시 묻지 않는다.
    store.want("way/5013364");
    expect(timer.pending()).toBe(0);

    fail = false;
    store.retry("way/5013364");
    expect(store.get("way/5013364")).toEqual({ status: "loading" });
    timer.run();
    await flush();
    expect(calls).toEqual([["way/5013364", "node/7"], ["way/5013364"]]);
    expect(store.get("way/5013364")).toEqual({
      status: "ready",
      details: eiffel,
    });
    expect(store.get("node/7")).toEqual({ status: "failed" });
    // 받은 장소는 다시 받기를 눌러도 묻지 않는다.
    store.retry("way/5013364");
    expect(timer.pending()).toBe(0);
  });
});
