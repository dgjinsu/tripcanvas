import * as Y from "yjs";

// 여행 문서 `trip:{여행 id}`의 최상위 맵이다(docs/realtime.md의 '문서 구성').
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
  /** Day 번호("1", "2") → 시작 시각(자정부터 센 분, 결정 0058) */
  dayStarts: Y.Map<unknown>;
  /** 준비물 id → `{ text, order }` 한 값(결정 0060) */
  packingItems: Y.Map<unknown>;
  /** 준비물 id → `"each"`(각자)나 맡은 참여자 id. 없으면 맡은 사람이 없다 */
  packingAssignees: Y.Map<unknown>;
  /** 함께 챙길 것은 준비물 id → `{ by, at }`, 각자 챙길 것은 `{준비물 id}:{참여자 id}` → 체크한 시각 */
  packingChecks: Y.Map<unknown>;
  /** 준비물 id → `{ group, order }` 한 값. 묶음 이름(없으면 null)과 묶음 안의 순서 키(결정 0098) */
  packingPositions: Y.Map<unknown>;
  /** 준비물 id → 개수(2~99). 없으면 1개다(결정 0098) */
  packingCounts: Y.Map<unknown>;
  /** `{자리 핀 id}:{후보 핀 id}` → 후보로 넣은 시각(밀리초, 결정 0062) */
  slotPicks: Y.Map<unknown>;
  /** 지출 id → `{ text, order }` 한 값(결정 0064). 아래 네 맵도 키가 지출 id다 */
  expenseItems: Y.Map<unknown>;
  /** 금액(원) */
  expenseAmounts: Y.Map<unknown>;
  /** 낸 참여자 id */
  expensePayers: Y.Map<unknown>;
  /** 나눌 참여자 id의 배열 한 값 */
  expenseSharers: Y.Map<unknown>;
  /** Day 번호. 없으면 Day가 없다 */
  expenseDays: Y.Map<unknown>;
  /** 지출 id → 분류 코드(결정 0099). 없으면 분류가 없다 */
  expenseCategories: Y.Map<unknown>;
  /** 가계부에 하나인 값. `budget` → `{ amount, per }` 한 값(결정 0099) */
  ledger: Y.Map<unknown>;
  /** `{보낸 참여자 id}:{받은 참여자 id}:{차례}` → `{ won, by, at, received? }` 한 값. 정산대로 보낸 돈(결정 0100) */
  payments: Y.Map<unknown>;
  /** 지운 핀 id → `{ by, at, pin, stop, votes, ... }` 한 값. 되살릴 때 쓴다(결정 0078) */
  deletedPins: Y.Map<unknown>;
  /** 틀 id → `{ name, category, blocks, by, at }` 한 값. 핀 페이지를 틀로 저장한 것(결정 0101) */
  pageTemplates: Y.Map<unknown>;
  /** `{앞 핀 id}>{뒤 핀 id}` → 사람이 적은 구간 시간 `{ minutes, mode }` 한 값(결정 0104) */
  legTimes: Y.Map<unknown>;
  /** `"candidates"` → 후보 목록의 투표 마감 `{ endsAt, by, at }` 한 값(결정 0097). 자리의 마감은 자리 핀에 있다 */
  voteEnds: Y.Map<unknown>;
}

/** 최상위 맵은 이름으로 꺼낼 때 생기고 모든 문서에서 같은 맵으로 합쳐진다. 중첩 맵과 달리 동시에 만들어도 사라지지 않는다. */
export function tripMaps(doc: Y.Doc): TripMaps {
  return {
    pins: doc.getMap<unknown>("pins"),
    stops: doc.getMap<unknown>("stops"),
    votes: doc.getMap<unknown>("votes"),
    lodging: doc.getMap<unknown>("lodging"),
    comments: doc.getMap<unknown>("comments"),
    dayStarts: doc.getMap<unknown>("dayStarts"),
    packingItems: doc.getMap<unknown>("packingItems"),
    packingAssignees: doc.getMap<unknown>("packingAssignees"),
    packingChecks: doc.getMap<unknown>("packingChecks"),
    packingPositions: doc.getMap<unknown>("packingPositions"),
    packingCounts: doc.getMap<unknown>("packingCounts"),
    slotPicks: doc.getMap<unknown>("slotPicks"),
    expenseItems: doc.getMap<unknown>("expenseItems"),
    expenseAmounts: doc.getMap<unknown>("expenseAmounts"),
    expensePayers: doc.getMap<unknown>("expensePayers"),
    expenseSharers: doc.getMap<unknown>("expenseSharers"),
    expenseDays: doc.getMap<unknown>("expenseDays"),
    expenseCategories: doc.getMap<unknown>("expenseCategories"),
    ledger: doc.getMap<unknown>("ledger"),
    payments: doc.getMap<unknown>("payments"),
    deletedPins: doc.getMap<unknown>("deletedPins"),
    pageTemplates: doc.getMap<unknown>("pageTemplates"),
    legTimes: doc.getMap<unknown>("legTimes"),
    voteEnds: doc.getMap<unknown>("voteEnds"),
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

/** 한 자리의 후보 키는 모두 이 앞부분으로 시작한다(결정 0062). */
export function slotPickPrefix(slotId: string): string {
  return `${slotId}:`;
}

/** 쓰기 함수가 `doc.transact(fn, origin)`에 넘기는 출처 값이다. null과 undefined는 받지 않는다. 되돌리기에 들어가지 않기 때문이다. */
export type WriteOrigin = object | symbol | string;
