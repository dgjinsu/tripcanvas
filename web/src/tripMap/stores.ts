// 여행 지도 화면이 useSyncExternalStore로 구독하는 저장소들. React 없이 쓰고 테스트한다.
import type * as Y from "yjs";
import { observeBudget, readBudget, type Budget } from "../collab/budget";
import {
  observeComments,
  readComments,
  type PinComment,
} from "../collab/comments";
import {
  observeDeletedPins,
  readDeletedPins,
  type DeletedPin,
} from "../collab/deletedPins";
import {
  observeExpenses,
  readExpenses,
  type Expense,
} from "../collab/expenses";
import { observeLegTimes, readLegTimes } from "../collab/legTimes";
import { observeLodging, readLodging, type Lodging } from "../collab/lodging";
import {
  observePacking,
  readPacking,
  type PackingItem,
} from "../collab/packing";
import {
  observePayments,
  readPayments,
  type Payment,
} from "../collab/payments";
import type { Pin, VoteEnd } from "../collab/pins";
import { observeRoute, readRoute, type Route } from "../collab/route";
import {
  observeSavedTemplates,
  readSavedTemplates,
  type SavedTemplate,
} from "../collab/savedTemplates";
import { observeDayStarts, readDayStarts } from "../collab/schedule";
import { observeTripPins, readTripPins } from "../collab/slots";
import { observeVoteEnds, readCandidatesVoteEnd } from "../collab/voteEnds";
import { observeVotes, readVotes, type Voter } from "../collab/votes";
import {
  otherDevices,
  remoteDrags,
  remoteSelections,
  type AwarenessLike,
  type RemoteDrag,
} from "../presence/awareness";
import type { KakaoPinRef, PlaceResolver } from "../places/placeResolver";
import type { ManualLegTime } from "../trip/travelTime";
import { createLookupRetry } from "./lookupRetry";
import type { PlaceLookup } from "./pinViews";

/** useSyncExternalStore에 그대로 넘길 수 있게 함수 속성으로 둔다 */
export interface Store<T> {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => T;
}

/**
 * 여행 문서에서 읽은 값. 바뀔 때만 새 값을 만든다.
 * 구독할 때 다시 읽는다. 첫 렌더와 구독 사이에 서버나 기기 저장에서 들어온 변경을 놓치지 않는다.
 * `key`는 두 값이 같은지 비교할 문자열을 만든다.
 */
function createDocStore<T>(
  observe: (listener: () => void) => () => void,
  read: () => T,
  key: (value: T) => string,
): Store<T> {
  let snapshot: T | null = null;
  return {
    subscribe(listener) {
      const off = observe(() => {
        snapshot = null;
        listener();
      });
      if (snapshot !== null) {
        const fresh = read();
        if (key(fresh) !== key(snapshot)) {
          snapshot = fresh;
          listener();
        }
      }
      return off;
    },
    getSnapshot() {
      snapshot ??= read();
      return snapshot;
    },
  };
}

/** 여행 문서의 핀 목록. 자리는 후보와 정한 장소를 채워 준다(결정 0062) */
export function createPinsStore(doc: Y.Doc): Store<Pin[]> {
  return createDocStore(
    (listener) => observeTripPins(doc, listener),
    () => readTripPins(doc),
    (pins) => JSON.stringify(pins),
  );
}

/** 핀 id → 투표한 사람들. 지워진 핀의 표는 뺀다 */
export function createVotesStore(
  doc: Y.Doc,
): Store<ReadonlyMap<string, readonly Voter[]>> {
  return createDocStore<ReadonlyMap<string, readonly Voter[]>>(
    (listener) => observeVotes(doc, listener),
    () => readVotes(doc),
    (votes) => JSON.stringify([...votes.entries()]),
  );
}

/** 후보 목록의 투표 마감(결정 0097). 없으면 null이다. 자리의 마감은 핀에 있다 */
export function createCandidatesVoteEndStore(
  doc: Y.Doc,
): Store<VoteEnd | null> {
  return createDocStore(
    (listener) => observeVoteEnds(doc, listener),
    () => readCandidatesVoteEnd(doc),
    (end) => JSON.stringify(end),
  );
}

/** 핀 id → 댓글. 먼저 쓴 것부터다. 지워진 핀의 댓글은 뺀다(결정 0059) */
export function createCommentsStore(
  doc: Y.Doc,
): Store<ReadonlyMap<string, readonly PinComment[]>> {
  return createDocStore<ReadonlyMap<string, readonly PinComment[]>>(
    (listener) => observeComments(doc, listener),
    () => readComments(doc),
    (comments) => JSON.stringify([...comments.entries()]),
  );
}

/**
 * 확정 핀의 Day와 순서. `dayCount`는 여행 기간의 Day 수다. 기간 밖 Day는 Day가 없는 것으로 본다(결정 0021).
 * 기간이 바뀌면 화면이 저장소를 새로 만든다.
 */
export function createRouteStore(doc: Y.Doc, dayCount: number): Store<Route> {
  return createDocStore(
    (listener) => observeRoute(doc, listener),
    () => readRoute(doc, dayCount),
    (route) => JSON.stringify([[...route.days.entries()], route.unscheduled]),
  );
}

/**
 * 밤마다 정한 숙소. `dayCount`는 여행 기간의 Day 수다. 기간 밖 밤과 지워진 숙소는 없는 것으로 본다(결정 0026).
 * 기간이 바뀌면 화면이 저장소를 새로 만든다.
 */
export function createLodgingStore(
  doc: Y.Doc,
  dayCount: number,
): Store<Lodging> {
  return createDocStore(
    (listener) => observeLodging(doc, listener),
    () => readLodging(doc, dayCount),
    (lodging) => JSON.stringify([...lodging.nights]),
  );
}

/** Day마다 정한 시작 시각. 기간 밖 Day는 없는 것으로 본다(결정 0058). 기간이 바뀌면 화면이 새로 만든다 */
export function createDayStartsStore(
  doc: Y.Doc,
  dayCount: number,
): Store<ReadonlyMap<number, number>> {
  return createDocStore<ReadonlyMap<number, number>>(
    (listener) => observeDayStarts(doc, listener),
    () => readDayStarts(doc, dayCount),
    (starts) => JSON.stringify([...starts]),
  );
}

/** 사람이 적은 구간 이동 시간(결정 0104) */
export function createLegTimesStore(
  doc: Y.Doc,
): Store<ReadonlyMap<string, ManualLegTime>> {
  return createDocStore<ReadonlyMap<string, ManualLegTime>>(
    (listener) => observeLegTimes(doc, listener),
    () => readLegTimes(doc),
    (times) => JSON.stringify([...times]),
  );
}

/** 준비물 목록(결정 0060) */
export function createPackingStore(doc: Y.Doc): Store<PackingItem[]> {
  return createDocStore(
    (listener) => observePacking(doc, listener),
    () => readPacking(doc),
    (items) => JSON.stringify(items),
  );
}

/** 핀 페이지를 저장한 틀(결정 0101). 새것부터다 */
export function createSavedTemplatesStore(doc: Y.Doc): Store<SavedTemplate[]> {
  return createDocStore(
    (listener) => observeSavedTemplates(doc, listener),
    () => readSavedTemplates(doc),
    (templates) => JSON.stringify(templates),
  );
}

/** 가계부의 쓴 돈 목록(결정 0064) */
export function createExpensesStore(doc: Y.Doc): Store<Expense[]> {
  return createDocStore(
    (listener) => observeExpenses(doc, listener),
    () => readExpenses(doc),
    (expenses) => JSON.stringify(expenses),
  );
}

/** 가계부 예산(결정 0099). 없으면 null이다 */
export function createBudgetStore(doc: Y.Doc): Store<Budget | null> {
  return createDocStore(
    (listener) => observeBudget(doc, listener),
    () => readBudget(doc),
    (budget) => JSON.stringify(budget),
  );
}

/** 정산대로 보낸 돈(결정 0100) */
export function createPaymentsStore(doc: Y.Doc): Store<Payment[]> {
  return createDocStore(
    (listener) => observePayments(doc, listener),
    () => readPayments(doc),
    (payments) => JSON.stringify(payments),
  );
}

/** 되살릴 수 있는 지운 장소(결정 0078). 30일 지난 것은 문서가 바뀔 때 다시 읽으며 빠진다 */
export function createDeletedPinsStore(
  doc: Y.Doc,
  now: () => number = Date.now,
): Store<DeletedPin[]> {
  return createDocStore(
    (listener) => observeDeletedPins(doc, listener),
    () => readDeletedPins(doc, now()),
    (pins) => JSON.stringify(pins),
  );
}

export interface PlaceLookupStore extends Store<
  ReadonlyMap<string, PlaceLookup>
> {
  /** 아직 찾지 않은 카카오 핀을 찾기 시작한다. 이미 찾았거나 찾는 중이면 넘어간다 */
  ensure(refs: readonly KakaoPinRef[]): void;
  /** 못 찾은(실패한) 장소를 다시 찾는다 */
  retry(ref: KakaoPinRef): void;
}

/** 찾은 결과를 화면에 알리는 간격. 핀이 많으면 응답이 초당 수십 개씩 온다 */
export const LOOKUP_NOTIFY_MS = 100;

/**
 * 카카오 핀을 다시 찾은 결과(결정 0007, 0016). 장소 id가 키다. 화면 메모리에만 둔다.
 * 실패(error)는 다시 시도할 수 있고, 못 찾음(missing)은 그대로 둔다.
 * 같은 장소를 다른 검색어로 넣은 핀이 있으면, 한 검색어로 못 찾았을 때 아직 안 써 본 검색어로 다시 찾는다.
 * 실패(error)하면 다른 검색어로 넘어가지 않고 "다시 찾기"를 기다린다. 실패한 검색어는 써 본 것으로 치지 않는다.
 * 호출 제한(429)에 걸린 장소만 시간이 지난 뒤 저절로 다시 찾는다(`lookupRetry.ts`). 기다리는 동안에도 실패로 둔다.
 */
export function createPlaceLookupStore(
  resolver: Pick<PlaceResolver, "resolveKakaoPin" | "peek">,
): PlaceLookupStore {
  let lookups = new Map<string, PlaceLookup>();
  const listeners = new Set<() => void>();
  /** 장소 id → 핀들이 쓴 검색어 */
  const queries = new Map<string, Set<string>>();
  /** 장소 id → 이미 써 본 검색어 */
  const tried = new Map<string, Set<string>>();

  const addTo = (map: Map<string, Set<string>>, ref: KakaoPinRef) => {
    const set = map.get(ref.placeId) ?? new Set<string>();
    set.add(ref.query);
    map.set(ref.placeId, set);
  };

  const untriedQuery = (placeId: string): string | undefined => {
    const done = tried.get(placeId);
    for (const query of queries.get(placeId) ?? []) {
      if (!done?.has(query)) {
        return query;
      }
    }
    return undefined;
  };

  let notifiedAt = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const notify = () => {
    timer = null;
    notifiedAt = performance.now();
    for (const listener of listeners) {
      listener();
    }
  };

  // 값은 바로 바꾸고 알림만 모은다. 알릴 때마다 지도 화면 전체를 다시 그리기 때문이다(결정 0046).
  const set = (placeId: string, lookup: PlaceLookup) => {
    lookups = new Map(lookups).set(placeId, lookup);
    if (timer !== null) {
      return;
    }
    const wait = notifiedAt + LOOKUP_NOTIFY_MS - performance.now();
    if (wait <= 0) {
      notify();
    } else {
      timer = setTimeout(notify, wait);
    }
  };

  const autoRetry = createLookupRetry(
    (ref) => start(ref),
    (placeId) => lookups.get(placeId)?.status === "error",
  );

  const start = (ref: KakaoPinRef) => {
    const known = resolver.peek(ref.placeId);
    if (known) {
      set(ref.placeId, { status: "found", place: known });
      autoRetry.settled(ref.placeId);
      return;
    }
    set(ref.placeId, { status: "loading" });
    resolver.resolveKakaoPin(ref).then(
      (place) => {
        // 결과를 받은 검색어만 써 본 것으로 친다. 실패한 검색어는 다시 찾기 때 다시 쓴다.
        addTo(tried, ref);
        // 기다리는 사이 검색 결과로 이미 찾았으면 덮어쓰지 않는다.
        if (lookups.get(ref.placeId)?.status === "found") {
          autoRetry.settled(ref.placeId);
          return;
        }
        // 그사이 다른 핀의 검색 결과에서 이 장소가 나왔을 수 있다.
        const found = place ?? resolver.peek(ref.placeId);
        if (found) {
          set(ref.placeId, { status: "found", place: found });
          autoRetry.settled(ref.placeId);
          return;
        }
        const next = untriedQuery(ref.placeId);
        if (next === undefined) {
          set(ref.placeId, { status: "missing" });
          autoRetry.settled(ref.placeId);
        } else {
          start({ placeId: ref.placeId, query: next });
        }
      },
      (error: unknown) => {
        if (lookups.get(ref.placeId)?.status !== "found") {
          set(ref.placeId, { status: "error" });
          autoRetry.failed(ref, error);
        }
        autoRetry.settled(ref.placeId);
      },
    );
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      autoRetry.setActive(true);
      return () => {
        listeners.delete(listener);
        autoRetry.setActive(listeners.size > 0);
      };
    },
    getSnapshot: () => lookups,
    ensure(refs) {
      for (const ref of refs) {
        addTo(queries, ref);
        const current = lookups.get(ref.placeId);
        // 찾는 중에 검색 결과로 넣어 둔 장소가 생기면 바로 쓴다.
        // 못 찾은 장소에 새 검색어로 넣은 핀이 오면 그 검색어로 다시 찾는다.
        if (
          !current ||
          (current.status !== "found" && resolver.peek(ref.placeId)) ||
          (current.status === "missing" &&
            !tried.get(ref.placeId)?.has(ref.query))
        ) {
          start(ref);
        }
      }
    },
    retry(ref) {
      if (lookups.get(ref.placeId)?.status === "error") {
        autoRetry.forget(ref.placeId);
        start(ref);
      }
    },
  };
}

export interface RemotePinState {
  /** 남이 끄는 핀. 핀 종류는 그릴 때 본다(직접 핀만 흐리게 그린다) */
  drags: ReadonlyMap<string, RemoteDrag>;
  /** 남이 고른 핀 → 고른 사람 색 */
  selections: ReadonlyMap<string, string>;
  /**
   * 참여자 id → 그 사람이 연 핀들. 기기마다 하나라 여럿일 수 있다.
   * `selections`는 핀마다 한 사람의 색만 남겨서 누가 열었는지 찾는 데 쓸 수 없다.
   */
  openPins: ReadonlyMap<string, readonly string[]>;
  /** 접속한 다른 기기의 참여자 id. 정렬했고 겹치지 않는다. 목록에 없는 사람을 찾는 데 쓴다(결정 0008) */
  participantIds: readonly string[];
}

const EMPTY_REMOTE: RemotePinState = {
  drags: new Map(),
  selections: new Map(),
  openPins: new Map(),
  participantIds: [],
};

function remoteKey(state: RemotePinState): string {
  return JSON.stringify([
    [...state.drags],
    [...state.selections],
    [...state.openPins],
    state.participantIds,
  ]);
}

/**
 * 남의 끌기, 선택, 접속한 참여자. 커서만 바뀌는 접속 상태 변경(초당 20번)에는 새 값을 만들지 않는다.
 * 그래야 커서가 움직일 때마다 지도 화면 전체를 다시 그리지 않는다.
 */
export function createRemotePinStore(
  awareness: AwarenessLike | null,
): Store<RemotePinState> {
  let snapshot = EMPTY_REMOTE;
  let key = remoteKey(snapshot);
  const compute = () => {
    if (!awareness) {
      return;
    }
    const devices = otherDevices(awareness.getStates(), awareness.clientID);
    const openPins = new Map<string, string[]>();
    for (const { presence } of devices) {
      const id = presence.participant?.id;
      if (id !== undefined && presence.selection) {
        openPins.set(id, [...(openPins.get(id) ?? []), presence.selection]);
      }
    }
    const next = {
      drags: remoteDrags(devices, () => true),
      selections: remoteSelections(devices),
      openPins,
      participantIds: [
        ...new Set(
          devices.flatMap(({ presence }) =>
            presence.participant ? [presence.participant.id] : [],
          ),
        ),
      ].sort(),
    };
    const nextKey = remoteKey(next);
    if (nextKey !== key) {
      snapshot = next;
      key = nextKey;
    }
  };
  compute();
  return {
    subscribe(listener) {
      if (!awareness) {
        return () => undefined;
      }
      const handler = () => {
        const before = snapshot;
        compute();
        if (snapshot !== before) {
          listener();
        }
      };
      awareness.on("change", handler);
      // 처음 읽은 뒤 구독하기 전에 바뀐 접속 상태를 놓치지 않는다.
      handler();
      return () => awareness.off("change", handler);
    },
    getSnapshot: () => snapshot,
  };
}
