import * as Y from "yjs";
import {
  DELETED_KEEP_MS,
  DELETED_MAX,
  isRecord,
  newestFirst,
  readRecord,
} from "./deletedRecord";
import { isCategory, pinMapOf, readPin, type Category } from "./pins";
import { canFillSlot } from "./slots";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 지운 장소 모아 보기와 되살리기(결정 0078). 기록은 pins.ts의 deletePin이 쓴다.
// 되살리기는 같은 핀 id로 핀을 다시 만든다. 핀 페이지 문서가 그대로 이어진다(결정 0029).

export { DELETED_KEEP_MS, DELETED_MAX };

/** 지운 장소 목록의 한 줄. 카카오에서 받은 값은 없다. 이름이 없는 카카오 핀은 검색어로 부른다 */
export interface DeletedPin {
  id: string;
  /** 지운 참여자 id */
  by: string;
  /** 지운 시각(밀리초) */
  at: number;
  /** 사람이 쓴 이름. 자리면 자리 제목이다 */
  name?: string;
  /** 카카오 핀의 검색어 */
  query?: string;
  category: Category;
  /** 투표로 정할 자리였는지 */
  slot: boolean;
  /** 확정했던 장소인지. 숙소는 늘 false다 */
  confirmed: boolean;
  /** 동선에 있던 Day. 없으면 null이다 */
  day: number | null;
  votes: number;
  comments: number;
  /** 이 숙소로 정했던 밤 */
  nights: number[];
}

function count(part: Record<string, unknown> | undefined): number {
  return part === undefined ? 0 : Object.keys(part).length;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function dayOf(stop: unknown): number | null {
  return isRecord(stop) &&
    typeof stop.day === "number" &&
    Number.isInteger(stop.day) &&
    stop.day >= 1
    ? stop.day
    : null;
}

/**
 * 되살릴 수 있는 지운 장소. 최근에 지운 것부터 200개까지다.
 * 모양이 틀린 기록, 30일 지난 기록, 핀이 지금 살아 있는 기록은 읽지 않는다. 지우지도 않는다.
 * 핀이 살아 있는데 기록이 남는 것은 되살리기와 다시 지우기가 겹쳤을 때다. 다음에 누가 핀을 지울 때 치운다.
 */
export function readDeletedPins(doc: Y.Doc, now: number): DeletedPin[] {
  const { pins, deletedPins } = tripMaps(doc);
  const list: DeletedPin[] = [];
  deletedPins.forEach((value, id) => {
    const record = readRecord(value);
    if (
      record === null ||
      record.at < now - DELETED_KEEP_MS ||
      pins.get(id) instanceof Y.Map
    ) {
      return;
    }
    const { pin } = record;
    const slot = pin.slot === true;
    const category = isCategory(pin.category) ? pin.category : "other";
    const row: DeletedPin = {
      id,
      by: record.by,
      at: record.at,
      category,
      slot,
      confirmed:
        slot ||
        (category !== "lodging" &&
          pin.confirmed !== undefined &&
          pin.confirmed !== null),
      day: dayOf(record.stop),
      votes: count(record.votes),
      comments: count(record.comments),
      nights: Object.keys(record.lodging ?? {})
        .map(Number)
        .filter((night) => Number.isInteger(night) && night >= 1)
        .sort((a, b) => a - b),
    };
    const name = textOf(pin.name);
    if (name !== undefined) {
      row.name = name;
    }
    const query = isRecord(pin.kakao) ? textOf(pin.kakao.query) : undefined;
    if (query !== undefined) {
      row.query = query;
    }
    list.push(row);
  });
  return list
    .sort((a, b) =>
      newestFirst({ key: a.id, at: a.at }, { key: b.id, at: b.at }),
    )
    .slice(0, DELETED_MAX);
}

/**
 * 이 핀을 누가 지운 기록이 문서에 있는지. 오래됐거나 모양이 틀린 기록도 센다.
 * 공유받기 화면이 넣은 핀이 없을 때, 서버에 갔다가 남이 지운 것인지 가린다(결정 0039, 0083)
 */
export function hasDeleteRecord(doc: Y.Doc, pinId: string): boolean {
  return tripMaps(doc).deletedPins.has(pinId);
}

/** 지운 장소가 바뀌면 부른다. 핀이 돌아오거나 사라지면 목록도 바뀌므로 `pins`도 본다 */
export function observeDeletedPins(
  doc: Y.Doc,
  listener: () => void,
): () => void {
  const { pins, deletedPins } = tripMaps(doc);
  const handler = () => listener();
  pins.observe(handler);
  deletedPins.observe(handler);
  return () => {
    pins.unobserve(handler);
    deletedPins.unobserve(handler);
  };
}

export type RestoreResult =
  | {
      status: "restored";
      /** 동선에 있던 Day가 지금 기간 밖이면 그 Day. 항목은 남아 Day 없는 확정 장소로 보인다 */
      outsideDay: number | null;
      /** 그사이 다른 숙소로 정해져서 돌려놓지 않은 밤 */
      takenNights: number[];
      /** 그사이 다른 장소로 정해져서 이 장소로 돌려놓지 않은 자리 핀 id */
      takenSlots: string[];
    }
  /** 핀이 이미 있다. 남이 먼저 되살렸다 */
  | { status: "live" }
  /** 기록이 없다. 남이 되살렸다가 다시 지웠거나 오래되어 버렸다 */
  | { status: "gone" };

/**
 * 지운 핀을 같은 id로 되살린다. 핀, 동선 자리, 표, 댓글, 숙소 밤, 자리의 후보와 정한 장소를 한 트랜잭션에서 쓰고 기록을 지운다.
 * 되돌리기 한 번에 다시 지워지고 기록이 돌아온다.
 *
 * - 핀이 지금 있으면 아무것도 쓰지 않는다(`live`). 같은 키에 핀 맵을 또 넣으면 남이 그 맵에 쓴 값이 사라진다.
 * - 그사이 남이 쓴 값은 덮지 않는다. 키가 이미 있는 표, 댓글, 동선 항목은 그대로 둔다.
 * - 다른 숙소가 정해진 밤은 돌려놓지 않는다(`takenNights`). 다른 장소로 정해 둔 자리의 `choice`도 그대로 둔다(`takenSlots`).
 *   읽는 쪽이 비었다고 보는 값(없는 핀이나 숙소가 아닌 핀을 가리키는 밤, 없는 핀을 가리키는 `choice`)은 비었다고 본다.
 * - 동선 항목은 지울 때의 `{ day, order }` 그대로 쓴다. Day가 기간 밖이면 읽는 쪽이 Day 없는 확정 장소로 본다.
 *   기간을 다시 늘리면 돌아온다(docs/realtime.md의 '동선').
 */
export function restorePin(
  doc: Y.Doc,
  pinId: string,
  ctx: { origin: WriteOrigin; dayCount: number },
): RestoreResult {
  const { pins, stops, votes, comments, lodging, slotPicks, deletedPins } =
    tripMaps(doc);
  if (pinMapOf(doc, pinId) !== null) {
    return { status: "live" };
  }
  const record = readRecord(deletedPins.get(pinId));
  if (record === null) {
    return { status: "gone" };
  }
  const day = dayOf(record.stop);
  const takenNights: number[] = [];
  const takenSlots: string[] = [];
  doc.transact(() => {
    pins.set(pinId, new Y.Map<unknown>(Object.entries(record.pin)));
    if (record.stop !== undefined && !stops.has(pinId)) {
      stops.set(pinId, record.stop);
    }
    const putMissing = (
      map: Y.Map<unknown>,
      part: Record<string, unknown> | undefined,
    ) => {
      for (const [key, value] of Object.entries(part ?? {})) {
        if (!map.has(key)) {
          map.set(key, value);
        }
      }
    };
    putMissing(votes, record.votes);
    putMissing(comments, record.comments);
    putMissing(slotPicks, record.slotPicks);
    for (const [night, value] of Object.entries(record.lodging ?? {})) {
      const now: unknown = lodging.get(night);
      const holder =
        isRecord(now) && typeof now.pinId === "string" ? now.pinId : null;
      // 비었거나, 이 핀이거나, 읽는 쪽이 빈 밤으로 보는 값(없는 핀, 숙소가 아닌 핀)일 때만 돌려놓는다.
      if (
        holder === null ||
        holder === pinId ||
        pinMapOf(doc, holder)?.get("category") !== "lodging"
      ) {
        if (holder !== pinId) {
          lodging.set(night, value);
        }
      } else {
        takenNights.push(Number(night));
      }
    }
    for (const [slotId, choice] of Object.entries(record.choices ?? {})) {
      const slot = pinMapOf(doc, slotId);
      if (slot === null || slot.get("slot") !== true) {
        continue;
      }
      const now: unknown = slot.get("choice");
      const holder =
        isRecord(now) && typeof now.pinId === "string" ? now.pinId : null;
      // 정한 장소가 없거나, 지워진 핀이나 자리를 채울 수 없는 핀(숙소, 자리)을 가리키면
      // 읽는 쪽이 정하지 않은 자리로 본다. 그때만 돌려놓는다.
      const place = holder === null ? null : readPin(doc, holder);
      if (place === null || !canFillSlot(place)) {
        slot.set("choice", choice);
      } else if (holder !== pinId) {
        takenSlots.push(slotId);
      }
    }
    deletedPins.delete(pinId);
  }, ctx.origin);
  return {
    status: "restored",
    outsideDay: day !== null && day > ctx.dayCount ? day : null,
    takenNights: takenNights.sort((a, b) => a - b),
    takenSlots,
  };
}
