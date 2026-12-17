import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { KeyValueStorage } from "../auth/tokenStorage";
import { groupNews, liveNews, type NewsEvent } from "./newsEvents";
import { createNewsSeenStore, isSeen } from "./newsSeen";

/** 이만큼 아무것도 누르거나 움직이지 않으면 화면을 켜 두고 자리를 비운 것으로 본다 */
const AWAY_MS = 5 * 60_000;

/** 소식을 눌러 장소를 보고 이 안에 돌아오면 새 소식 표시를 이어서 보여 준다 */
const RETURN_MS = 10 * 60_000;

/**
 * 서버와 맞췄다는 신호 뒤에 기다리는 시간. 거절된 사이에 고친 것이 있으면 서버 내용보다 신호가 먼저 온다.
 * 그때 들어온 것을 보는 동안의 일로 치거나, 서버 내용 없이 처음의 기준을 세우지 않게 한다.
 */
export const SETTLE_MS = 1000;

const NONE: ReadonlySet<string> = new Set();
const INPUTS = ["pointerdown", "pointermove", "wheel", "keydown"] as const;

export interface News {
  /** 새 소식의 줄 수. 묶은 것은 하나로 센다 */
  count: number;
  /** 패널에 새것으로 보여 줄 소식. 패널을 열어 둔 동안 남아 있다 */
  fresh: readonly NewsEvent[];
  /** 전에 본 소식 */
  past: readonly NewsEvent[];
  /** 패널을 열기 직전에 부른다 */
  onOpen: () => void;
  /** 소식을 눌러 다른 곳으로 갔다 */
  onVisit: () => void;
}

/**
 * 새 소식과 봤는지(결정 0067). 문서를 읽기만 한다.
 *
 * - 처음 여는 사람은 서버와 문서를 맞춘 때를 기준으로 삼는다. 그 전의 일은 새 소식이 아니다.
 * - 패널이 열려 있고 탭이 보이면 본 것이다.
 * - 화면을 보는 동안 들어온 것도 본 것이다. 탭이 숨었거나 자리를 비웠으면 새 소식으로 쌓인다.
 */
export function useNews({
  tripId,
  meId,
  events,
  seenComments,
  synced,
  open,
  openStorage,
}: {
  tripId: string;
  meId: string;
  /** 최근 것부터. 바뀔 때만 새 배열이어야 한다 */
  events: readonly NewsEvent[];
  /** 핀 카드에서 읽은 댓글 id. 새 소식으로 다시 알리지 않는다 */
  seenComments: ReadonlySet<string>;
  /** 서버와 문서를 맞췄는지 */
  synced: boolean;
  open: boolean;
  /** 본 표시를 적을 저장소. 처음 것만 쓴다. 견본 여행은 메모리를 넘긴다(결정 0068) */
  openStorage?: () => KeyValueStorage;
}): News {
  const [store] = useState(() =>
    createNewsSeenStore(tripId, meId, openStorage),
  );
  const seen = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const unseen = useMemo(
    () =>
      seen === null
        ? []
        : events.filter(
            (event) =>
              !isSeen(event, seen) &&
              !(event.commentId && seenComments.has(event.commentId)),
          ),
    [events, seen, seenComments],
  );
  const count = useMemo(() => groupNews(unseen).length, [unseen]);

  // 패널을 열면 바로 본 것으로 적는다. 무엇이 새것이었는지는 따로 들고 있는다.
  const [shown, setShown] = useState(NONE);
  if (open && unseen.some((event) => !shown.has(event.key))) {
    setShown(new Set([...shown, ...unseen.map((event) => event.key)]));
  }
  const fresh = useMemo(
    () => events.filter((event) => shown.has(event.key)),
    [events, shown],
  );
  const past = useMemo(
    () => events.filter((event) => !shown.has(event.key)),
    [events, shown],
  );
  const visitedAt = useRef(-Infinity);
  const onOpen = useCallback(() => {
    if (Date.now() - visitedAt.current > RETURN_MS) {
      setShown(NONE);
    }
    visitedAt.current = -Infinity;
  }, []);
  const onVisit = useCallback(() => {
    visitedAt.current = Date.now();
  }, []);

  const inputAt = useRef(0);
  useEffect(() => {
    const touch = () => {
      inputAt.current = Date.now();
    };
    touch();
    const options = { capture: true, passive: true };
    for (const type of INPUTS) {
      window.addEventListener(type, touch, options);
    }
    document.addEventListener("visibilitychange", touch);
    return () => {
      for (const type of INPUTS) {
        window.removeEventListener(type, touch, options);
      }
      document.removeEventListener("visibilitychange", touch);
    };
  }, []);

  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!synced) {
      return;
    }
    const timer = setTimeout(() => setSettled(true), SETTLE_MS);
    return () => {
      clearTimeout(timer);
      setSettled(false);
    };
  }, [synced]);

  // 그리기 전에 적는다. 보는 동안 들어온 소식의 수가 잠깐 떴다 사라지지 않게 한다.
  const before = useRef<{ keys: ReadonlySet<string>; settled: boolean }>(null);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = { keys: new Set(events.map((e) => e.key)), settled };
    if (!synced || !settled) {
      return;
    }
    if (store.getSnapshot() === null) {
      store.mark(events, events);
      return;
    }
    // 끊겼다 다시 맞추며 한꺼번에 들어온 것은 보는 동안 바뀐 것이 아니다.
    const now = Date.now();
    if (
      last?.settled &&
      document.visibilityState === "visible" &&
      now - inputAt.current < AWAY_MS
    ) {
      store.mark(liveNews(events, last.keys, now), events);
    }
  }, [events, synced, settled, store]);

  useEffect(() => {
    if (!open || seen === null) {
      return;
    }
    const mark = () => {
      if (document.visibilityState === "visible") {
        store.mark(events, events);
      }
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [open, seen, events, store]);

  return { count, fresh, past, onOpen, onVisit };
}
