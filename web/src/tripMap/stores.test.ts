import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { ApiError } from "../api/client";
import type { Place } from "../api/endpoints";
import { createDroppedPin, renamePin, setPinCategory } from "../collab/pins";
import { confirmPin } from "../collab/route";
import { vote } from "../collab/votes";
import type { PlaceResolver } from "../places/placeResolver";
import { createAwarenessGroup, destroyAwareness } from "../test/awarenessPair";
import { AUTO_RETRY_DEFAULT_MS, AUTO_RETRY_MAX } from "./lookupRetry";
import {
  createPinsStore,
  createPlaceLookupStore,
  createRemotePinStore,
  createRouteStore,
  createVotesStore,
  LOOKUP_NOTIFY_MS,
} from "./stores";

const place = (placeId: string): Place => ({
  placeId,
  name: "국제시장",
  category: null,
  address: null,
  roadAddress: null,
  phone: null,
  lat: 35.1,
  lng: 129.03,
  placeUrl: null,
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("핀 저장소", () => {
  it("핀이 바뀔 때만 새 목록을 만든다", () => {
    const doc = new Y.Doc();
    const store = createPinsStore(doc);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const empty = store.getSnapshot();
    expect(store.getSnapshot()).toBe(empty);

    const id = createDroppedPin(
      doc,
      { position: { lat: 35, lng: 129 } },
      { participantId: "p1", origin: "me" },
    );
    expect(listener).toHaveBeenCalledTimes(1);
    const one = store.getSnapshot();
    expect(one.map((p) => p.id)).toEqual([id]);

    renamePin(doc, id, "시장", "me");
    expect(store.getSnapshot()).not.toBe(one);
    expect(store.getSnapshot()[0]?.name).toBe("시장");
    off();
  });
});

describe("구독 전에 들어온 변경", () => {
  it("핀 저장소: 처음 읽은 뒤 구독하기 전에 서버에서 핀이 오면 구독할 때 알린다", () => {
    const server = new Y.Doc();
    createDroppedPin(
      server,
      { position: { lat: 35, lng: 129 } },
      { participantId: "p2", origin: "x" },
    );
    const doc = new Y.Doc();
    const store = createPinsStore(doc);
    expect(store.getSnapshot()).toEqual([]);
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), "provider");

    const listener = vi.fn();
    store.subscribe(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toHaveLength(1);
  });

  it("핀 저장소: 그사이 바뀐 것이 없으면 알리지 않고 같은 배열을 준다", () => {
    const doc = new Y.Doc();
    const store = createPinsStore(doc);
    const first = store.getSnapshot();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(first);
  });
});

describe("카카오 핀 다시 찾기 저장소", () => {
  function fakeResolver() {
    const pending = new Map<
      string,
      { resolve: (p: Place | null) => void; reject: (e: unknown) => void }
    >();
    const known = new Map<string, Place>();
    const resolver: Pick<PlaceResolver, "resolveKakaoPin" | "peek"> = {
      resolveKakaoPin: vi.fn(
        ({ placeId }: { placeId: string }) =>
          new Promise<Place | null>((resolve, reject) =>
            pending.set(placeId, { resolve, reject }),
          ),
      ),
      peek: (placeId) => known.get(placeId),
    };
    return { resolver, pending, known };
  }

  it("한 장소는 한 번만 찾고, 찾음·못 찾음을 기억한다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    const refs = [
      { placeId: "k1", query: "국제시장" },
      { placeId: "k2", query: "없는 곳" },
    ];
    store.ensure(refs);
    store.ensure(refs);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().get("k1")).toEqual({ status: "loading" });

    pending.get("k1")?.resolve(place("k1"));
    pending.get("k2")?.resolve(null);
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
    expect(store.getSnapshot().get("k2")).toEqual({ status: "missing" });

    store.ensure(refs);
    store.retry(refs[1]!);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(2);
  });

  it("잇달아 찾으면 알림을 모은다. 값은 바로 바뀌고 마지막 알림은 빠지지 않는다", () => {
    vi.useFakeTimers();
    try {
      const { resolver, known } = fakeResolver();
      const store = createPlaceLookupStore(resolver);
      const listener = vi.fn();
      store.subscribe(listener);
      const refs = Array.from({ length: 30 }, (_, i) => ({
        placeId: `k${i}`,
        query: "시장",
      }));
      for (const { placeId } of refs) {
        known.set(placeId, place(placeId));
      }
      store.ensure(refs);
      expect(store.getSnapshot().size).toBe(30);
      expect(listener).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(LOOKUP_NOTIFY_MS);
      expect(listener).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(LOOKUP_NOTIFY_MS * 5);
      expect(listener).toHaveBeenCalledTimes(2);

      // 한참 뒤의 변경은 기다리지 않고 알린다.
      known.set("late", place("late"));
      store.ensure([{ placeId: "late", query: "시장" }]);
      expect(listener).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("실패는 다시 찾을 수 있다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    const ref = { placeId: "k1", query: "국제시장" };
    store.ensure([ref]);
    pending.get("k1")?.reject(new Error("502"));
    await flush();
    expect(store.getSnapshot().get("k1")).toEqual({ status: "error" });

    store.retry(ref);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(2);
    pending.get("k1")?.resolve(place("k1"));
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });

  describe("호출 제한(429)", () => {
    const limited = (retryAfter: number | null) =>
      new ApiError(429, "TOO_MANY_REQUESTS", null, retryAfter);
    const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    const ref = (n: number) => ({ placeId: `k${n}`, query: "시장" });

    afterEach(() => vi.useRealTimers());

    function setup() {
      vi.useFakeTimers();
      const fake = fakeResolver();
      const store = createPlaceLookupStore(fake.resolver);
      const off = store.subscribe(() => undefined);
      const calls = () =>
        vi.mocked(fake.resolver.resolveKakaoPin).mock.calls.length;
      const status = (n: number) => store.getSnapshot().get(`k${n}`)?.status;
      return { ...fake, store, off, calls, status };
    }

    it("서버가 알려 준 시간이 지나면 저절로 다시 찾는다. 기다리는 동안은 실패다", async () => {
      const { store, pending, calls, status } = setup();
      store.ensure([ref(1)]);
      pending.get("k1")?.reject(limited(12));
      await tick(11_900);
      expect(status(1)).toBe("error");
      expect(calls()).toBe(1);
      await tick(200);
      expect(calls()).toBe(2);
      pending.get("k1")?.resolve(place("k1"));
      await tick(0);
      expect(status(1)).toBe("found");
    });

    it("여럿이면 하나씩 이어서 찾고, 또 막히면 모두 그만큼 더 기다린다", async () => {
      const { store, pending, calls } = setup();
      store.ensure([ref(1), ref(2), ref(3)]);
      for (const n of [1, 2, 3]) {
        pending.get(`k${n}`)?.reject(limited(10));
      }
      await tick(10_000);
      expect(calls()).toBe(4);
      await tick(5_000);
      expect(calls()).toBe(4);
      pending.get("k1")?.resolve(place("k1"));
      await tick(0);
      expect(calls()).toBe(5);
      pending.get("k2")?.reject(limited(10));
      await tick(9_900);
      expect(calls()).toBe(5);
      await tick(200);
      expect(calls()).toBe(6);
    });

    it("세 번 다시 찾아도 막히면 멈춘다. 사람이 누르면 처음부터 센다", async () => {
      const { store, pending, calls, status } = setup();
      store.ensure([ref(1)]);
      for (let i = 0; i < 6; i++) {
        pending.get("k1")?.reject(limited(null));
        await tick(AUTO_RETRY_DEFAULT_MS);
      }
      expect(calls()).toBe(1 + AUTO_RETRY_MAX);
      expect(status(1)).toBe("error");

      store.retry(ref(1));
      expect(calls()).toBe(2 + AUTO_RETRY_MAX);
      pending.get("k1")?.reject(limited(null));
      await tick(AUTO_RETRY_DEFAULT_MS);
      expect(calls()).toBe(3 + AUTO_RETRY_MAX);
    });

    it("기다리는 동안 사람이 누르면 바로 찾고, 예약은 지운다", async () => {
      const { store, pending, calls } = setup();
      store.ensure([ref(1)]);
      pending.get("k1")?.reject(limited(10));
      await tick(1_000);
      store.retry(ref(1));
      expect(calls()).toBe(2);
      pending.get("k1")?.resolve(place("k1"));
      await tick(60_000);
      expect(calls()).toBe(2);
    });

    it("기다리는 동안 검색 결과로 찾았으면 부르지 않는다", async () => {
      const { store, pending, calls, known, status } = setup();
      store.ensure([ref(1)]);
      pending.get("k1")?.reject(limited(10));
      await tick(0);
      known.set("k1", place("k1"));
      store.ensure([ref(1)]);
      await tick(60_000);
      expect(status(1)).toBe("found");
      expect(calls()).toBe(1);
    });

    it("화면을 떠나면 부르지 않고, 다시 구독하면 이어서 찾는다", async () => {
      const { store, off, pending, calls } = setup();
      store.ensure([ref(1)]);
      pending.get("k1")?.reject(limited(10));
      await tick(0);
      off();
      await tick(60_000);
      expect(calls()).toBe(1);
      store.subscribe(() => undefined);
      await tick(0);
      expect(calls()).toBe(2);
    });

    it("다른 실패는 저절로 다시 찾지 않는다", async () => {
      const { store, pending, calls } = setup();
      store.ensure([ref(1)]);
      pending.get("k1")?.reject(new ApiError(502, null, null));
      await tick(3_600_000);
      expect(calls()).toBe(1);
    });
  });

  it("같은 장소를 다른 검색어로 넣은 핀이 있으면, 한 검색어로 못 찾았을 때 다른 검색어로 찾는다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    store.ensure([{ placeId: "k1", query: "시장" }]);
    // 찾는 중에 같은 장소를 다른 검색어로 넣은 핀이 온다.
    store.ensure([
      { placeId: "k1", query: "시장" },
      { placeId: "k1", query: "국제시장" },
    ]);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(1);

    pending.get("k1")?.resolve(null);
    await flush();
    expect(resolver.resolveKakaoPin).toHaveBeenLastCalledWith({
      placeId: "k1",
      query: "국제시장",
    });
    expect(store.getSnapshot().get("k1")).toEqual({ status: "loading" });

    pending.get("k1")?.resolve(place("k1"));
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });

  it("모든 검색어로 못 찾아야 못 찾음이고, 나중에 새 검색어로 넣은 핀이 오면 다시 찾는다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    store.ensure([{ placeId: "k1", query: "시장" }]);
    pending.get("k1")?.resolve(null);
    await flush();
    expect(store.getSnapshot().get("k1")).toEqual({ status: "missing" });

    store.ensure([{ placeId: "k1", query: "시장" }]);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(1);

    store.ensure([
      { placeId: "k1", query: "시장" },
      { placeId: "k1", query: "국제시장" },
    ]);
    expect(resolver.resolveKakaoPin).toHaveBeenCalledTimes(2);
    pending.get("k1")?.resolve(null);
    await flush();
    expect(store.getSnapshot().get("k1")).toEqual({ status: "missing" });
  });

  it("찾는 사이 검색 결과로 찾은 장소는 늦게 온 못 찾음·실패로 덮지 않는다", async () => {
    for (const late of ["null", "reject"] as const) {
      const { resolver, pending, known } = fakeResolver();
      const store = createPlaceLookupStore(resolver);
      store.ensure([{ placeId: "k1", query: "시장" }]);
      known.set("k1", place("k1"));
      store.ensure([{ placeId: "k1", query: "시장" }]);
      expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });

      if (late === "null") {
        pending.get("k1")?.resolve(null);
      } else {
        pending.get("k1")?.reject(new Error("502"));
      }
      await flush();
      expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
    }
  });

  it("못 찾음을 받았을 때 그사이 다른 핀의 검색에서 그 장소가 나왔으면 찾음이다", async () => {
    const { resolver, pending, known } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    store.ensure([{ placeId: "k1", query: "시장" }]);
    known.set("k1", place("k1"));
    pending.get("k1")?.resolve(null);
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });

  it("실패한 검색어는 써 본 것으로 치지 않는다: 다른 검색어가 못 찾은 뒤 다시 찾기로 그 검색어를 쓴다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    const q1 = { placeId: "k1", query: "시장" };
    const q2 = { placeId: "k1", query: "국제시장" };
    store.ensure([q1, q2]);
    pending.get("k1")?.resolve(null);
    await flush();
    pending.get("k1")?.reject(new Error("502"));
    await flush();
    expect(store.getSnapshot().get("k1")).toEqual({ status: "error" });

    // 시장 줄의 "다시 찾기"를 눌러도 국제시장으로 이어서 찾는다.
    store.retry(q1);
    pending.get("k1")?.resolve(null);
    await flush();
    expect(resolver.resolveKakaoPin).toHaveBeenLastCalledWith(q2);
    pending.get("k1")?.resolve(place("k1"));
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });

  it("첫 검색어가 실패한 뒤 새 검색어로 넣은 핀에서 다시 찾기를 누르면, 새 검색어가 못 찾아도 첫 검색어로 다시 찾는다", async () => {
    const { resolver, pending } = fakeResolver();
    const store = createPlaceLookupStore(resolver);
    const q1 = { placeId: "k1", query: "시장" };
    const q2 = { placeId: "k1", query: "국제시장" };
    store.ensure([q1]);
    pending.get("k1")?.reject(new Error("502"));
    await flush();
    store.ensure([q1, q2]);
    expect(store.getSnapshot().get("k1")).toEqual({ status: "error" });

    store.retry(q2);
    pending.get("k1")?.resolve(null);
    await flush();
    expect(resolver.resolveKakaoPin).toHaveBeenLastCalledWith(q1);
    pending.get("k1")?.resolve(place("k1"));
    await flush();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });

  it("검색 결과로 넣어 둔 장소는 부르지 않고 바로 쓴다", () => {
    const { resolver, known } = fakeResolver();
    known.set("k1", place("k1"));
    const store = createPlaceLookupStore(resolver);
    store.ensure([{ placeId: "k1", query: "국제시장" }]);
    expect(resolver.resolveKakaoPin).not.toHaveBeenCalled();
    expect(store.getSnapshot().get("k1")).toMatchObject({ status: "found" });
  });
});

describe("남의 끌기와 선택 저장소", () => {
  const groups: ReturnType<typeof createAwarenessGroup>[] = [];
  afterEach(() => {
    for (const group of groups.splice(0)) {
      destroyAwareness(...group);
    }
  });

  it("커서만 바뀌면 새 값을 만들지 않고, 끌기·선택이 바뀌면 만든다", () => {
    const group = createAwarenessGroup(2);
    groups.push(group);
    const [me, other] = group as [(typeof group)[0], (typeof group)[0]];
    other.setLocalStateField("participant", {
      id: "p2",
      nickname: "민지",
      color: "#DB2777",
    });
    const store = createRemotePinStore(me);
    const listener = vi.fn();
    store.subscribe(listener);
    const first = store.getSnapshot();

    other.setLocalStateField("cursor", { lat: 35, lng: 129, t: 1 });
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(first);

    other.setLocalStateField("drag", { pinId: "c", lat: 36, lng: 128 });
    other.setLocalStateField("selection", "c");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().drags.get("c")?.position).toEqual({
      lat: 36,
      lng: 128,
    });
    expect(store.getSnapshot().selections.get("c")).toBe("#DB2777");
    expect([...store.getSnapshot().openPins]).toEqual([["p2", ["c"]]]);

    // 내 기기의 선택은 남의 선택이 아니다.
    me.setLocalStateField("selection", "d");
    expect(store.getSnapshot().selections.has("d")).toBe(false);
  });

  it("여럿이 같은 핀을 열어도 누가 열었는지 저마다 남긴다", () => {
    const group = createAwarenessGroup(3);
    groups.push(group);
    const [me, ...others] = group;
    others.forEach((other, i) => {
      other.setLocalStateField("participant", {
        id: `q${i}`,
        nickname: `친구${i}`,
        color: "#DB2777",
      });
      other.setLocalStateField("selection", "pin-1");
    });
    const { openPins } = createRemotePinStore(me!).getSnapshot();
    expect(openPins.get("q0")).toEqual(["pin-1"]);
    expect(openPins.get("q1")).toEqual(["pin-1"]);
  });

  it("처음 읽은 뒤 구독하기 전에 남이 핀을 고르면 구독할 때 알린다", () => {
    const group = createAwarenessGroup(2);
    groups.push(group);
    const [me, other] = group as [(typeof group)[0], (typeof group)[0]];
    other.setLocalStateField("participant", {
      id: "p2",
      nickname: "민지",
      color: "#DB2777",
    });
    const store = createRemotePinStore(me);
    store.getSnapshot();
    other.setLocalStateField("selection", "pin-1");

    const listener = vi.fn();
    store.subscribe(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().selections.get("pin-1")).toBe("#DB2777");
    expect(store.getSnapshot().participantIds).toEqual(["p2"]);
  });

  it("접속 상태가 없으면 비어 있다", () => {
    const store = createRemotePinStore(null);
    expect(store.getSnapshot().drags.size).toBe(0);
    expect(store.subscribe(() => undefined)).toBeTypeOf("function");
  });
});

describe("표와 동선 저장소", () => {
  const newPin = (doc: Y.Doc) =>
    createDroppedPin(
      doc,
      { position: { lat: 35, lng: 129 } },
      { participantId: "p1", origin: "me" },
    );

  it("표 저장소는 투표하면 알리고 새 값을 만든다", () => {
    const doc = new Y.Doc();
    const id = newPin(doc);
    const store = createVotesStore(doc);
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const before = store.getSnapshot();

    vote(doc, id, "p2", "me", () => 7);
    expect(listener).toHaveBeenCalled();
    expect(store.getSnapshot()).not.toBe(before);
    expect(store.getSnapshot().get(id)).toEqual([
      { participantId: "p2", at: 7 },
    ]);
    off();
  });

  it("동선 저장소는 확정과 카테고리 바꾸기에 따라 Day를 다시 읽는다", () => {
    const doc = new Y.Doc();
    const id = newPin(doc);
    const store = createRouteStore(doc, 3);
    const listener = vi.fn();
    const off = store.subscribe(listener);

    confirmPin(doc, id, 2, { participantId: "p1", origin: "me" });
    expect(listener).toHaveBeenCalled();
    expect(store.getSnapshot().days.get(2)).toEqual([id]);

    setPinCategory(doc, id, "lodging", "me");
    expect(store.getSnapshot().days.size).toBe(0);
    off();
  });

  it("기간 밖 Day는 Day가 없는 것으로 읽는다", () => {
    const doc = new Y.Doc();
    const id = newPin(doc);
    confirmPin(doc, id, 3, { participantId: "p1", origin: "me" });
    expect(createRouteStore(doc, 2).getSnapshot().unscheduled).toEqual([id]);
  });
});
