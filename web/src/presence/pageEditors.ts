// 핀 페이지 문서의 접속 상태에서 같이 있는 사람을 읽는다(결정 0028).
// 페이지 문서에는 여행 문서와 같은 `participant`를 싣는다. BlockNote(y-prosemirror)는 따로 `user`와 `cursor`를 싣는다.
// `cursor`는 편집기에 글자 위치가 있을 때만 값이 있고, 편집기를 벗어나면 null이다. 이것으로 "편집 중"을 가른다.
import { parseParticipant } from "./awareness";

export interface PagePerson {
  id: string;
  nickname: string;
  color: string;
  /** 이 사람의 기기 중 하나라도 편집기에 글자 위치가 있다 */
  editing: boolean;
}

function hasEditorCursor(state: Record<string, unknown>): boolean {
  const cursor = state.cursor;
  return typeof cursor === "object" && cursor !== null && "anchor" in cursor;
}

/**
 * 나를 뺀, 이 페이지를 연 사람. 참여자 id로 묶는다(결정 0009). 편집 중인 사람을 먼저, 그다음 닉네임 순이다.
 * 닉네임과 색은 clientId가 가장 작은 기기의 값을 쓴다. 참여자를 보내지 않은 기기는 뺀다.
 */
export function pagePeople(
  states: ReadonlyMap<number, Record<string, unknown>>,
  meId: string,
): PagePerson[] {
  const people = new Map<string, PagePerson>();
  for (const [, state] of [...states.entries()].sort(([a], [b]) => a - b)) {
    const participant = parseParticipant(state.participant);
    if (!participant || participant.id === meId) {
      continue;
    }
    const editing = hasEditorCursor(state);
    const person = people.get(participant.id);
    if (person) {
      person.editing ||= editing;
    } else {
      people.set(participant.id, { ...participant, editing });
    }
  }
  return [...people.values()].sort(
    (a, b) =>
      Number(b.editing) - Number(a.editing) ||
      a.nickname.localeCompare(b.nickname, "ko") ||
      a.id.localeCompare(b.id),
  );
}

/** 바뀌었는지 비교할 때 쓰는 열쇠. 남의 글자 위치만 움직였으면 같다 */
export function pagePeopleKey(people: readonly PagePerson[]): string {
  return JSON.stringify(
    people.map((p) => [p.id, p.nickname, p.color, p.editing]),
  );
}

export interface PagePeopleStore {
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => PagePerson[];
}

interface PageAwareness {
  getStates(): Map<number, Record<string, unknown>>;
  on(event: "change", handler: () => void): void;
  off(event: "change", handler: () => void): void;
}

/** 페이지를 연 사람 목록을 React 밖에서 들고 있는다. 남의 글자 위치만 움직이면 알리지 않는다 */
export function createPagePeopleStore(
  awareness: PageAwareness,
  meId: string,
): PagePeopleStore {
  const compute = () => pagePeople(awareness.getStates(), meId);
  const listeners = new Set<() => void>();
  let snapshot = compute();
  let key = pagePeopleKey(snapshot);
  const onChange = () => {
    const next = compute();
    const nextKey = pagePeopleKey(next);
    if (nextKey !== key) {
      snapshot = next;
      key = nextKey;
      for (const listener of [...listeners]) {
        listener();
      }
    }
  };
  return {
    subscribe: (listener) => {
      if (listeners.size === 0) {
        awareness.on("change", onChange);
        // 처음 읽은 뒤 구독하기 전에 바뀌었을 수 있다.
        onChange();
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          awareness.off("change", onChange);
        }
      };
    },
    getSnapshot: () => snapshot,
  };
}
