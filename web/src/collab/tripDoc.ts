import * as Y from "yjs";

// 여행 문서 `trip:{여행 id}`의 다섯 맵이다(docs/realtime.md의 '문서 구성').
// 맵 이름은 이 파일에만 적는다. 다른 파일은 tripMaps()로 꺼낸다.

export interface TripMaps {
  /** 핀 id → 핀 필드를 담은 Y.Map */
  pins: Y.Map<unknown>;
  /** 핀 id → `{ day, order }` 한 값(결정 0021) */
  stops: Y.Map<unknown>;
  /** `{핀 id}:{참여자 id}` → 투표 시각(밀리초) */
  votes: Y.Map<unknown>;
  /** 밤 번호("1", "2") → `{ pinId, ... }` 한 값 */
  lodging: Y.Map<unknown>;
  /** `{핀 id}:{댓글 id}` → `{ by, at, text }` 한 값(결정 0059) */
  comments: Y.Map<unknown>;
}

/** 최상위 맵은 이름으로 꺼낼 때 생기고 모든 문서에서 같은 맵으로 합쳐진다. 중첩 맵과 달리 동시에 만들어도 사라지지 않는다. */
export function tripMaps(doc: Y.Doc): TripMaps {
  return {
    pins: doc.getMap<unknown>("pins"),
    stops: doc.getMap<unknown>("stops"),
    votes: doc.getMap<unknown>("votes"),
    lodging: doc.getMap<unknown>("lodging"),
    comments: doc.getMap<unknown>("comments"),
  };
}

/** 한 핀의 표 키는 모두 이 앞부분으로 시작한다. 구분자까지 넣어야 `p1`이 `p10`의 표를 잡지 않는다. */
export function voteKeyPrefix(pinId: string): string {
  return `${pinId}:`;
}

/** 한 핀의 댓글 키는 모두 이 앞부분으로 시작한다(결정 0059). */
export function commentKeyPrefix(pinId: string): string {
  return `${pinId}:`;
}

/** 쓰기 함수가 `doc.transact(fn, origin)`에 넘기는 출처 값이다. null과 undefined는 받지 않는다. 되돌리기에 들어가지 않기 때문이다. */
export type WriteOrigin = object | symbol | string;
