import type * as Y from "yjs";
import { readComments } from "./comments";
import { readPin, type Pin } from "./pins";

// 댓글 알림을 받을 사람(결정 0092). 문서를 읽기만 한다. 쓰지 않는다.
// 화면이 댓글을 쓴 뒤 이 값으로 API 서버에 알림을 부탁한다. 서버는 그 여행에 지금 있는 사람만 남긴다.

/** 부른 사람이 한 댓글에서 받는 알림의 수 상한. 부르는 횟수의 상한(MENTIONS_MAX)과 같다 */
const MENTIONS_SENT_MAX = 10;
/** 새 댓글을 받을 사람의 수 상한. 지금 있는 사람은 6명까지지만 나간 사람도 문서에 남아 있다 */
const FOLLOWERS_SENT_MAX = 30;
/** 서버가 받는 장소 이름 길이 */
const PLACE_MAX = 100;

export interface CommentPushTargets {
  /** 이 댓글에서 부른 사람. 나는 뺀다 */
  mentions: string[];
  /** 장소를 넣은 사람과 그 장소에 댓글을 쓴 사람. 나는 뺀다. 부른 사람도 들 수 있다 */
  followers: string[];
}

/**
 * 방금 쓴 댓글의 알림을 받을 사람. 그 댓글이나 핀이 문서에 없으면 null이다.
 * 새 댓글을 받는 사람은 핀을 만든 사람과, 그 핀의 다른 댓글을 쓴 사람이다. 순서는 핀을 만든 사람, 댓글 순서다.
 * 부른 사람이 두 목록에 다 들면 서버가 나를 불렀어요를 먼저 보낸다. 그 종류를 껐으면 새 댓글로 보낸다.
 * 한 사람은 한 종류만 받는다. 참여자 id의 꼴은 보지 않는다. 틀린 값은 서버가 버린다.
 */
export function commentPushTargets(
  doc: Y.Doc,
  pinId: string,
  commentId: string,
  meId: string,
): CommentPushTargets | null {
  const pin = readPin(doc, pinId);
  const comments = readComments(doc).get(pinId) ?? [];
  const comment = comments.find((c) => c.id === commentId);
  if (pin === null || comment === undefined) {
    return null;
  }
  const mentions = comment.mentions
    .filter((id) => id !== meId)
    .slice(0, MENTIONS_SENT_MAX);
  const skip = new Set([meId]);
  const followers: string[] = [];
  for (const id of [pin.createdBy, ...comments.map((c) => c.by)]) {
    if (id !== null && !skip.has(id)) {
      skip.add(id);
      followers.push(id);
    }
  }
  return { mentions, followers: followers.slice(0, FOLLOWERS_SENT_MAX) };
}

/** API 서버에 보내는 알림 부탁. `api/endpoints.ts`의 `CommentNotice`와 같은 모양이다 */
export interface CommentPushRequest extends CommentPushTargets {
  pinId: string;
  commentId: string;
  place: string;
  /** 문서에 쓴 글 그대로다. 부른 사람은 `<@참여자 id>`로 들어 있다 */
  text: string;
}

/**
 * 방금 쓴 댓글의 알림 부탁. 받을 사람이 없거나 댓글·핀이 문서에 없으면 null이다.
 * 글은 화면이 넘긴 글이 아니라 문서에 쓴 글이다.
 */
export function commentPushRequest(
  doc: Y.Doc,
  pinId: string,
  commentId: string,
  meId: string,
): CommentPushRequest | null {
  const targets = commentPushTargets(doc, pinId, commentId, meId);
  const pin = readPin(doc, pinId);
  const comment = (readComments(doc).get(pinId) ?? []).find(
    (c) => c.id === commentId,
  );
  if (
    targets === null ||
    pin === null ||
    comment === undefined ||
    targets.mentions.length + targets.followers.length === 0
  ) {
    return null;
  }
  return {
    pinId,
    commentId,
    place: pushPlaceName(pin),
    text: comment.text,
    ...targets,
  };
}

/**
 * 알림에 적는 장소 이름. 사람이 쓴 이름이나 검색어다. 카카오에서 찾은 이름은 쓰지 않는다(결정 0007).
 * 투표로 정할 자리는 자리 제목이다. 없으면 빈 글이고 서버가 "이름 없는 장소"로 적는다.
 */
export function pushPlaceName(pin: Pin): string {
  const name = pin.slot
    ? pin.slot.title
    : (pin.name ?? (pin.kind === "kakao" ? pin.kakao.query : ""));
  return name.trim().slice(0, PLACE_MAX);
}
