import type * as Y from "yjs";
import { readPin } from "./pins";
import { tripMaps, voteKeyPrefix, type WriteOrigin } from "./tripDoc";

// 투표는 docs/realtime.md의 '투표'를 따른다.
// 키는 `{핀 id}:{참여자 id}` 하나이고 값은 투표 시각(밀리초)이다. 취소하면 키를 지운다.
// 두 번 눌러도 한 표이고, 여럿이 동시에 눌러도 키가 달라서 충돌하지 않는다.
// 핀 id별 맵을 한 겹 더 두지 않는다. 표가 없는 핀에 두 사람이 동시에 첫 표를 누르면 한 표가 사라지기 때문이다.

/** 투표한 사람 하나. 시각을 모르면(값이 틀리면) null이다 */
export interface Voter {
  participantId: string;
  at: number | null;
}

export function voteKey(pinId: string, participantId: string): string {
  return `${voteKeyPrefix(pinId)}${participantId}`;
}

/** 표 키를 핀 id와 참여자 id로 나눈다. 핀 id와 참여자 id는 UUID라서 `:`가 없다. 틀린 키는 null이다 */
function parseVoteKey(
  key: string,
): { pinId: string; participantId: string } | null {
  const at = key.indexOf(":");
  if (at <= 0 || at === key.length - 1 || key.indexOf(":", at + 1) !== -1) {
    return null;
  }
  return { pinId: key.slice(0, at), participantId: key.slice(at + 1) };
}

function checkIds(pinId: string, participantId: string): void {
  if (pinId === "" || pinId.includes(":")) {
    throw new RangeError("pinId: 비었거나 `:`가 있다");
  }
  if (participantId === "" || participantId.includes(":")) {
    throw new RangeError("participantId: 비었거나 `:`가 있다");
  }
}

/**
 * 핀 id → 투표한 사람들. 먼저 투표한 사람부터, 시각이 같으면 참여자 id 순서다.
 * `pins`에 없는 핀의 표는 뺀다(고아). 표가 없는 핀은 키가 없다.
 */
export function readVotes(doc: Y.Doc): Map<string, Voter[]> {
  const byPin = new Map<string, Voter[]>();
  const alive = new Map<string, boolean>();
  tripMaps(doc).votes.forEach((value, key) => {
    const parsed = parseVoteKey(key);
    if (parsed === null) {
      return;
    }
    let ok = alive.get(parsed.pinId);
    if (ok === undefined) {
      ok = readPin(doc, parsed.pinId) !== null;
      alive.set(parsed.pinId, ok);
    }
    if (!ok) {
      return;
    }
    const voters = byPin.get(parsed.pinId) ?? [];
    voters.push({
      participantId: parsed.participantId,
      at: typeof value === "number" && Number.isFinite(value) ? value : null,
    });
    byPin.set(parsed.pinId, voters);
  });
  for (const voters of byPin.values()) {
    voters.sort(compareVoters);
  }
  return byPin;
}

function compareVoters(a: Voter, b: Voter): number {
  const at = a.at ?? Number.NEGATIVE_INFINITY;
  const bt = b.at ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) {
    return at < bt ? -1 : 1;
  }
  return a.participantId < b.participantId
    ? -1
    : a.participantId > b.participantId
      ? 1
      : 0;
}

/** 한 핀에 투표한 사람들. 핀이 없으면 빈 배열이다 */
export function readPinVoters(doc: Y.Doc, pinId: string): Voter[] {
  return readVotes(doc).get(pinId) ?? [];
}

/**
 * 투표한다. 이미 투표했으면 아무것도 쓰지 않는다. 핀이 없거나 자리면 false다. 자리는 후보 장소에 투표한다.
 * 다시 누르면 취소하는 것은 화면이 정한다. 화면은 지금 표를 보고 vote나 unvote를 부른다.
 */
export function vote(
  doc: Y.Doc,
  pinId: string,
  participantId: string,
  origin: WriteOrigin,
  now: () => number = Date.now,
): boolean {
  checkIds(pinId, participantId);
  const pin = readPin(doc, pinId);
  if (pin === null || pin.slot) {
    return false;
  }
  const votes = tripMaps(doc).votes;
  const key = voteKey(pinId, participantId);
  if (!votes.has(key)) {
    doc.transact(() => votes.set(key, now()), origin);
  }
  return true;
}

/**
 * 표를 취소한다. 표가 없으면 아무것도 쓰지 않는다.
 * 핀이 지워졌어도 표가 남아 있으면 지운다. 고아를 치우는 것이라 해가 없다. 표가 있었으면 true다.
 */
export function unvote(
  doc: Y.Doc,
  pinId: string,
  participantId: string,
  origin: WriteOrigin,
): boolean {
  checkIds(pinId, participantId);
  const votes = tripMaps(doc).votes;
  const key = voteKey(pinId, participantId);
  if (!votes.has(key)) {
    return false;
  }
  doc.transact(() => votes.delete(key), origin);
  return true;
}

/** 표나 핀이 바뀌면 부른다. 핀이 지워지면 그 핀의 표가 고아가 되므로 핀도 본다. 끄는 함수를 돌려준다 */
export function observeVotes(doc: Y.Doc, listener: () => void): () => void {
  const { pins, votes } = tripMaps(doc);
  const handler = () => listener();
  votes.observe(handler);
  pins.observe(handler);
  return () => {
    votes.unobserve(handler);
    pins.unobserve(handler);
  };
}
