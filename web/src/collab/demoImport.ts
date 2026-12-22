import { generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";
import type { LatLng } from "../geo/latLng";
import { commentKey, readComments } from "./comments";
import { readExpenses } from "./expenses";
import { mentionToken, splitMentions } from "./mentions";
import { moneyValue } from "./money";
import { EACH, readPacking } from "./packing";
import type { Pin } from "./pins";
import { tripMaps } from "./tripDoc";
import { writeTripCopy, type TripCopyOptions } from "./tripCopy";
import { readVotes, voteKey } from "./votes";

// 견본 여행에서 해 본 것을 새 여행으로 옮긴다(결정 0102).
//
// - 여행 복사(결정 0079)와 같이 복사본을 Yjs 업데이트 바이트로 한 번 짓는다. 넣는 길도 같다(`applyTripCopy`).
// - 핀, 동선, 숙소, 자리, 시각, 준비물 글은 여행 복사의 `writeTripCopy`가 쓴다.
// - 여기서는 그 위에 "내가 한 것"을 더 옮긴다. 내 표, 내 댓글, 나에게 맡긴 준비물과 내 체크, 가계부다.
// - 견본 친구는 새 여행에 없다. 그 사람의 id를 하나도 남기지 않는다. 남기면 화면이 참여자 목록을 자꾸 다시 받는다.
// - 견본 검색은 카카오가 아니라 손으로 적은 장소다. 그 핀은 이름과 위치를 넣은 직접 핀으로 바꾼다.

/** 견본 검색의 장소. 손으로 적은 이름과 어림 좌표다. 카카오에서 받은 값이 아니다 */
export interface DemoPlace {
  name: string;
  position: LatLng;
}

export interface DemoImportOptions extends TripCopyOptions {
  /** 견본 문서에서 나의 참여자 id */
  sourceMe: string;
  /** 견본 검색으로 넣은 핀의 장소 id → 이름과 위치. 모르면 null이다 */
  placeOf: (placeId: string) => DemoPlace | null;
  /** 견본 참여자 id → 이름. 내 댓글에서 견본 친구를 부른 자리를 글로 바꿀 때 쓴다 */
  nameOf: (participantId: string) => string | null;
}

/** 견본 문서를 그대로 바이트로 담는다. 로그인하는 동안 이 기기에 둔다 */
export function snapshotTripDoc(doc: Y.Doc): Uint8Array {
  return Y.encodeStateAsUpdate(doc);
}

/** 담아 둔 바이트로 읽기만 할 문서를 연다. 다 쓰면 `destroy`한다. 깨진 바이트면 던진다 */
export function openTripSnapshot(update: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, update);
  } catch (error) {
    doc.destroy();
    throw error;
  }
  return doc;
}

function isTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** 견본 검색의 핀(카카오 핀 모양)을 직접 핀으로 바꾼다. 다른 핀은 그대로다 */
function placeToDropped(
  pin: Pin,
  placeOf: (placeId: string) => DemoPlace | null,
): Pin {
  if (pin.kind !== "kakao") {
    return pin;
  }
  const { kakao, ...rest } = pin;
  const place = placeOf(kakao.placeId);
  return {
    ...rest,
    kind: "dropped",
    name: pin.name ?? place?.name ?? kakao.query,
    position: place
      ? { lat: place.position.lat, lng: place.position.lng }
      : null,
  };
}

/** 나를 부른 자리는 새 여행의 나로, 견본 친구를 부른 자리는 `@이름` 글로 바꾼다 */
function retargetMentions(
  text: string,
  sourceMe: string,
  participantId: string,
  nameOf: (participantId: string) => string | null,
): string {
  return splitMentions(text)
    .map((part) => {
      if (part.kind === "text") {
        return part.text;
      }
      return part.id === sourceMe
        ? mentionToken(participantId)
        : `@${nameOf(part.id) ?? "견본 친구"}`;
    })
    .join("");
}

/**
 * 견본 문서로 새 여행에 넣을 바이트를 한 번 짓는다. `source`는 읽기만 한다.
 * 돌려준 바이트를 여행 복사의 자리(`savePendingCopy`)에 두면 여행 화면이 `applyTripCopy`로 넣는다.
 */
export function buildDemoImport(
  source: Y.Doc,
  options: DemoImportOptions,
): Uint8Array {
  const { sourceMe, participantId, dayCount, placeOf, nameOf } = options;
  if (sourceMe === "") {
    throw new RangeError("sourceMe: 비어 있다");
  }
  const at = options.now ? options.now() : Date.now();
  const newId = options.newId ?? (() => crypto.randomUUID());

  const copy = new Y.Doc();
  try {
    copy.transact(() => {
      const ids = writeTripCopy(source, copy, {
        sourceDays: options.sourceDays,
        dayCount,
        participantId,
        now: () => at,
        newId,
        mapPin: (pin) => placeToDropped(pin, placeOf),
      });
      const maps = tripMaps(copy);

      // 내 표. 투표한 시각을 그대로 둔다. 견본 친구의 표는 옮기지 않는다.
      for (const [pinId, voters] of readVotes(source)) {
        const to = ids.pins.get(pinId);
        const mine = voters.find((voter) => voter.participantId === sourceMe);
        if (to !== undefined && mine !== undefined) {
          maps.votes.set(voteKey(to, participantId), mine.at ?? at);
        }
      }

      // 내 댓글. 쓴 시각을 그대로 둔다. 견본 친구의 댓글은 옮기지 않는다.
      for (const [pinId, comments] of readComments(source)) {
        const to = ids.pins.get(pinId);
        if (to === undefined) {
          continue;
        }
        for (const comment of comments) {
          if (comment.by !== sourceMe) {
            continue;
          }
          maps.comments.set(commentKey(to, newId()), {
            by: participantId,
            at: comment.at ?? at,
            text: retargetMentions(
              comment.text,
              sourceMe,
              participantId,
              nameOf,
            ),
          });
        }
      }

      // 준비물은 여행 복사가 글, 순서, "각자"를 넣었다. 나에게 맡긴 것과 내 체크를 더한다.
      const checks = tripMaps(source).packingChecks;
      for (const item of readPacking(source)) {
        const to = ids.packing.get(item.id);
        if (to === undefined) {
          continue;
        }
        if (item.assignee === sourceMe) {
          maps.packingAssignees.set(to, participantId);
        }
        if (item.assignee === EACH) {
          if (item.packedBy.includes(sourceMe)) {
            const when = checks.get(`${item.id}:${sourceMe}`);
            maps.packingChecks.set(
              `${to}:${participantId}`,
              isTime(when) ? when : at,
            );
          }
        } else if (item.packed?.by === sourceMe) {
          const value = checks.get(item.id) as { at?: unknown } | undefined;
          maps.packingChecks.set(to, {
            by: participantId,
            at: isTime(value?.at) ? value.at : at,
          });
        }
      }

      // 가계부는 줄을 모두 옮긴다. 낸 사람과 나눌 사람은 나다. 새 기간 밖의 Day는 뺀다.
      const expenses = readExpenses(source);
      const keys = generateNKeysBetween(null, null, expenses.length);
      expenses.forEach((expense, index) => {
        const id = newId();
        maps.expenseItems.set(id, { text: expense.text, order: keys[index] });
        maps.expenseAmounts.set(id, moneyValue(expense.money));
        maps.expensePayers.set(id, participantId);
        maps.expenseSharers.set(id, [participantId]);
        if (expense.day !== null && expense.day <= dayCount) {
          maps.expenseDays.set(id, expense.day);
        }
      });
    });
    return Y.encodeStateAsUpdate(copy);
  } finally {
    copy.destroy();
  }
}

/** 옮길 것의 수. 화면의 안내에 쓴다 */
export interface DemoImportCounts {
  /** 내 표 수 */
  votes: number;
  /** 내 댓글 수 */
  comments: number;
  /** 가계부 줄 수 */
  expenses: number;
  /** 새 기간 밖의 Day가 적혀 Day를 빼고 옮기는 가계부 줄 수 */
  overflowExpenses: number;
}

export function countDemoImport(
  source: Y.Doc,
  sourceMe: string,
  dayCount: number,
): DemoImportCounts {
  let votes = 0;
  for (const voters of readVotes(source).values()) {
    votes += voters.filter((voter) => voter.participantId === sourceMe).length;
  }
  let comments = 0;
  for (const list of readComments(source).values()) {
    comments += list.filter((comment) => comment.by === sourceMe).length;
  }
  const expenses = readExpenses(source);
  return {
    votes,
    comments,
    expenses: expenses.length,
    overflowExpenses: expenses.filter(
      (expense) => expense.day !== null && expense.day > dayCount,
    ).length,
  };
}
