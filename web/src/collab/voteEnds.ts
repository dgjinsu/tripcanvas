import type * as Y from "yjs";
import {
  isVoteEndTime,
  pinMapOf,
  readPin,
  readVoteEnd,
  type VoteEnd,
} from "./pins";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 투표 마감은 결정 0097을 따른다.
//
// - 자리의 마감은 자리 핀의 필드 `voteEnds`에 둔다. 자리와 함께 지워지고 되살아난다.
// - 후보 목록의 마감은 최상위 맵 `voteEnds`의 키 `candidates`에 둔다. 여행에 하나다.
// - 값은 `{ endsAt, by, at }` 한 값이다. 셋을 나눠 쓰지 않는다. 둘이 동시에 바꾸면 한 사람의 값이 통째로 남는다.
// - 마감 뒤의 표는 문서가 막지 않는다. 화면이 막는다. 읽는 쪽은 마감 뒤에 들어온 표도 센다.

/** 후보 목록의 마감을 두는 키 */
const CANDIDATES = "candidates";

/** 자리 핀에서 마감을 두는 필드 */
const SLOT_FIELD = "voteEnds";

export interface VoteEndContext {
  participantId: string;
  origin: WriteOrigin;
  now?: () => number;
}

function valueOf(
  endsAt: number,
  ctx: VoteEndContext,
): { endsAt: number; by: string; at: number } {
  if (!isVoteEndTime(endsAt)) {
    throw new RangeError("endsAt: 1 이상의 정수 밀리초여야 한다");
  }
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  return {
    endsAt,
    by: ctx.participantId,
    at: ctx.now ? ctx.now() : Date.now(),
  };
}

/**
 * 맵의 한 키에 마감을 쓰거나 지운다. 이미 같은 때거나 이미 없으면 아무것도 쓰지 않는다.
 * 같은 때를 다시 쓰면 정한 사람만 바뀌고 되돌리기 한 단계가 헛돈다.
 */
function write(
  doc: Y.Doc,
  map: Y.Map<unknown>,
  key: string,
  endsAt: number | null,
  ctx: VoteEndContext,
): void {
  if (endsAt === null) {
    if (map.has(key)) {
      doc.transact(() => map.delete(key), ctx.origin);
    }
    return;
  }
  const value = valueOf(endsAt, ctx);
  if (readVoteEnd(map.get(key))?.endsAt === endsAt) {
    return;
  }
  doc.transact(() => map.set(key, value), ctx.origin);
}

/** 후보 목록의 투표 마감. 없거나 모양이 틀리면 null이다 */
export function readCandidatesVoteEnd(doc: Y.Doc): VoteEnd | null {
  return readVoteEnd(tripMaps(doc).voteEnds.get(CANDIDATES));
}

/** 후보 목록의 투표 마감을 정한다. `null`이면 없앤다. 지난 때인지는 화면이 본다 */
export function setCandidatesVoteEnd(
  doc: Y.Doc,
  endsAt: number | null,
  ctx: VoteEndContext,
): void {
  write(doc, tripMaps(doc).voteEnds, CANDIDATES, endsAt, ctx);
}

/**
 * 자리의 투표 마감을 정한다. `null`이면 없앤다. 자리가 아니거나 없으면 false다.
 * 읽기는 핀의 `slot.ends`다(readPin, readTripPins).
 */
export function setSlotVoteEnd(
  doc: Y.Doc,
  slotId: string,
  endsAt: number | null,
  ctx: VoteEndContext,
): boolean {
  const map = pinMapOf(doc, slotId);
  if (map === null || !readPin(doc, slotId)?.slot) {
    return false;
  }
  write(doc, map, SLOT_FIELD, endsAt, ctx);
  return true;
}

/** 후보 목록의 마감이 바뀌면 부른다. 자리의 마감은 핀이 바뀐 것으로 안다. 끄는 함수를 돌려준다 */
export function observeVoteEnds(doc: Y.Doc, listener: () => void): () => void {
  const { voteEnds } = tripMaps(doc);
  const handler = () => listener();
  voteEnds.observe(handler);
  return () => voteEnds.unobserve(handler);
}
