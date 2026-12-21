import type * as Y from "yjs";
import {
  commentLength,
  mentionCount,
  mentionedIds,
  MENTIONS_MAX,
} from "./mentions";
import { readPin } from "./pins";
import { commentKeyPrefix, tripMaps, type WriteOrigin } from "./tripDoc";

// 핀 댓글은 결정 0059와 docs/realtime.md의 '댓글'을 따른다.
// 키는 `{핀 id}:{댓글 id}` 하나이고 값은 `{ by, at, text }` 한 값이다. 댓글마다 키가 달라서 동시에 써도 사라지지 않는다.
// 고치기는 없다. 고치기와 지우기가 겹치면 쓰기가 이겨서 지운 댓글이 되살아난다. 지우고 다시 쓴다.

/**
 * 댓글 하나는 앞뒤 공백을 지우고 이 길이까지다. 입력칸의 maxLength와 같다(UTF-16 길이).
 * 부른 사람(`<@참여자 id>`)은 한 글자로 센다(결정 0075).
 */
export const COMMENT_TEXT_MAX = 200;

/** 여행 하나의 댓글 수 상한. 여행 문서가 커지면 여는 속도가 느려진다(결정 0046, 0059) */
export const TRIP_COMMENTS_MAX = 1000;

/** Date가 다룰 수 있는 가장 큰 시각. 이보다 크면 날짜 글을 만들 수 없다 */
const MAX_TIME = 8.64e15;

/**
 * 댓글 쓰기의 출처. 되돌리기가 담는 출처가 아니라서, 쓴 댓글은 되돌리기로 사라지지 않는다.
 * 남이 이미 읽은 말이 상관없는 되돌리기에 딸려 사라지지 않게 한다. 지우기는 되돌릴 수 있다.
 */
const COMMENT_ORIGIN = Symbol("tripcanvas.comment");

export interface PinComment {
  id: string;
  pinId: string;
  /** 쓴 참여자 id. 없거나 틀리면 null이다 */
  by: string | null;
  /** 쓴 시각(밀리초). 없거나 틀리면 null이고 맨 앞에 둔다 */
  at: number | null;
  /** 문서에 쓴 글. 부른 사람은 `<@참여자 id>`로 들어 있다. 그릴 때는 `splitMentions`로 나눈다 */
  text: string;
  /** 부른 참여자 id. 글에서 계산한다. 처음 부른 순서이고 겹치지 않는다 */
  mentions: string[];
}

/** 쓰기 결과. `no-pin`은 남이 막 지운 핀, `full`은 상한에 닿은 여행이다 */
export type AddCommentResult = "added" | "no-pin" | "full";

export function commentKey(pinId: string, commentId: string): string {
  return `${commentKeyPrefix(pinId)}${commentId}`;
}

/** 줄바꿈은 빈칸으로 바꾸고 앞뒤 공백을 지운 글 */
export function cleanComment(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim();
}

function readTime(value: unknown): number | null {
  return typeof value === "number" && value >= 0 && value <= MAX_TIME
    ? value
    : null;
}

/** 키가 틀리거나 글이 없으면 null이다. 쓴 사람과 시각은 틀린 칸만 null로 둔다 */
function parseComment(key: string, value: unknown): PinComment | null {
  const at = key.indexOf(":");
  if (at <= 0 || at === key.length - 1 || key.indexOf(":", at + 1) !== -1) {
    return null;
  }
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.text !== "string" || record.text.trim() === "") {
    return null;
  }
  return {
    id: key.slice(at + 1),
    pinId: key.slice(0, at),
    by: typeof record.by === "string" && record.by !== "" ? record.by : null,
    at: readTime(record.at),
    text: record.text,
    mentions: mentionedIds(record.text),
  };
}

function compareComments(a: PinComment, b: PinComment): number {
  const at = a.at ?? Number.NEGATIVE_INFINITY;
  const bt = b.at ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) {
    return at < bt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 핀 id → 댓글. 먼저 쓴 것부터, 시각이 같으면 댓글 id 순서다. 댓글이 없는 핀은 키가 없다.
 * `pins`에 없는 핀의 댓글(고아)과 모양이 틀린 값은 뺀다. 지우지는 않는다.
 */
export function readComments(doc: Y.Doc): Map<string, PinComment[]> {
  const byPin = new Map<string, PinComment[]>();
  tripMaps(doc).comments.forEach((value, key) => {
    const comment = parseComment(key, value);
    if (comment === null) {
      return;
    }
    const list = byPin.get(comment.pinId);
    if (list) {
      list.push(comment);
    } else {
      byPin.set(comment.pinId, [comment]);
    }
  });
  for (const [pinId, list] of Array.from(byPin)) {
    if (readPin(doc, pinId) === null) {
      byPin.delete(pinId);
    } else {
      list.sort(compareComments);
    }
  }
  return byPin;
}

/**
 * 댓글을 쓴다. 되돌리기에 들어가지 않는다.
 * 시각은 내 시계와 "이 핀에서 본 마지막 시각 + 1" 중 큰 값이다. 시계가 느린 기기의 답도 본 댓글 아래에 온다.
 * 빈 글이거나 너무 길거나, 부른 횟수가 MENTIONS_MAX를 넘거나, 참여자 id가 비면 던진다. 화면이 먼저 막는다.
 * 누구를 불렀는지는 글 안에 있다. 댓글은 고치지 않으니 따로 키를 두지 않는다(결정 0075).
 * 상한은 내 문서를 보고 센다. 끊긴 채 여럿이 쓰면 조금 넘을 수 있다.
 */
export function addComment(
  doc: Y.Doc,
  pinId: string,
  text: string,
  ctx: { participantId: string; now?: () => number; newId?: () => string },
): AddCommentResult {
  const clean = cleanComment(text);
  if (clean === "" || commentLength(clean) > COMMENT_TEXT_MAX) {
    throw new RangeError(
      `text: 앞뒤 공백을 지우고 1~${COMMENT_TEXT_MAX}자여야 한다`,
    );
  }
  if (mentionCount(clean) > MENTIONS_MAX) {
    throw new RangeError(`text: ${MENTIONS_MAX}번까지 부를 수 있다`);
  }
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  if (readPin(doc, pinId) === null) {
    return "no-pin";
  }
  const { comments } = tripMaps(doc);
  if (comments.size >= TRIP_COMMENTS_MAX) {
    return "full";
  }
  const last = readComments(doc).get(pinId)?.at(-1)?.at ?? null;
  const now = ctx.now ? ctx.now() : Date.now();
  const at = last === null ? now : Math.min(Math.max(now, last + 1), MAX_TIME);
  const id = ctx.newId ? ctx.newId() : crypto.randomUUID();
  doc.transact(
    () =>
      comments.set(commentKey(pinId, id), {
        by: ctx.participantId,
        at,
        text: clean,
      }),
    COMMENT_ORIGIN,
  );
  return "added";
}

/**
 * 댓글을 지운다. 되돌리면 돌아온다. 남이 이미 지웠으면 false고 아무것도 쓰지 않는다.
 * 누가 지울 수 있는지는 화면이 canDeleteComment로 먼저 본다. 문서는 남의 댓글을 지우는 것을 막지 못한다.
 */
export function deleteComment(
  doc: Y.Doc,
  pinId: string,
  commentId: string,
  origin: WriteOrigin,
): boolean {
  const { comments } = tripMaps(doc);
  const key = commentKey(pinId, commentId);
  if (!comments.has(key)) {
    return false;
  }
  doc.transact(() => comments.delete(key), origin);
  return true;
}

/** 내 댓글은 내가, 남의 댓글은 여행을 만든 사람만 지운다(결정 0059) */
export function canDeleteComment(
  comment: PinComment,
  meId: string,
  amOwner: boolean,
): boolean {
  return amOwner || comment.by === meId;
}

/** 댓글이나 핀이 바뀌면 부른다. 핀이 지워지면 그 핀의 댓글이 고아가 되므로 핀도 본다. 끄는 함수를 돌려준다 */
export function observeComments(doc: Y.Doc, listener: () => void): () => void {
  const { pins, comments } = tripMaps(doc);
  const handler = () => listener();
  comments.observe(handler);
  pins.observe(handler);
  return () => {
    comments.unobserve(handler);
    pins.unobserve(handler);
  };
}
