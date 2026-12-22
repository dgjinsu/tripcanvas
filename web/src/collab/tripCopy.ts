import { generateNKeysBetween } from "fractional-indexing";
import * as Y from "yjs";
import { nightCountOf, readLodging } from "./lodging";
import { legTimeKey, parseLegTimeKey, readLegTimes } from "./legTimes";
import { EACH, readPacking } from "./packing";
import { readPins, type Pin } from "./pins";
import { readRoute } from "./route";
import { readSavedTemplates } from "./savedTemplates";
import { readDayStarts } from "./schedule";
import { canFillSlot } from "./slots";
import { tripMaps } from "./tripDoc";

// 여행 복사는 결정 0079를 따른다.
//
// - 복사본은 지금 여행 문서를 읽어 새 문서 하나에 짓고, Yjs 업데이트(바이트)로 한 번만 만든다.
// - 새 여행에는 그 바이트를 그대로 넣는다. 같은 바이트는 몇 번, 몇 기기에서 넣어도 한 번만 들어간다.
//   항목의 id가 (clientID, clock)이라서 이미 있는 항목은 건너뛰기 때문이다. 넣은 뒤 지운 것도 되살아나지 않는다.
// - 그래서 바이트를 새로 짓지 않는다. 새로 지으면 핀 id와 clientID가 달라져 핀이 두 번 들어간다.
// - 문서에 있던 값만 옮긴다. 카카오에서 받은 이름과 좌표는 처음부터 문서에 없다(결정 0007).
// - 표, 투표 마감, 확정한 사람, 댓글, 가계부, 준비물 체크와 맡은 사람, 참여자는 옮기지 않는다.
// - 저장한 핀 페이지 틀은 옮긴다. 다음 여행에서 다시 쓰는 길이다(결정 0101).

/** 복사본을 넣는 출처. 이 기기의 되돌리기에 담기지 않는다. 되돌리기 한 번에 복사본이 통째로 사라지지 않게 한다 */
export const TRIP_COPY_ORIGIN = Symbol("tripcanvas.tripCopy");

export interface TripCopyOptions {
  /** 지금 여행의 Day 수 */
  sourceDays: number;
  /** 새 여행의 Day 수. 넘치는 Day의 장소는 Day 없는 확정 장소가 된다 */
  dayCount: number;
  /** 새 여행에서 복사하는 사람의 참여자 id. 만든 사람, 확정한 사람, 정한 사람이 이 사람이 된다 */
  participantId: string;
  now?: () => number;
  newId?: () => string;
}

/** 복사본에 무엇이 들어가는지. 다이얼로그의 안내에 쓴다 */
export interface TripCopySummary {
  /** 장소와 정할 자리 수 */
  pins: number;
  /** 준비물 수 */
  packing: number;
  /** 저장한 핀 페이지 틀 수(결정 0101) */
  templates: number;
  /** 새 기간 밖이라 Day가 빠지는 장소가 있던 Day 번호 */
  overflowDays: number[];
  /** 그 Day들의 장소 수 */
  overflowStops: number;
  /** 새 기간 밖이라 옮기지 않는 숙소 확정의 밤 번호 */
  overflowNights: number[];
}

function checkDays(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${field}: 1 이상의 정수여야 한다`);
  }
}

/** 핀 하나를 새 핀 맵에 넣을 필드로 바꾼다. 읽을 때 걸러 낸 값만 쓴다 */
function pinEntries(
  pin: Pin,
  ids: ReadonlyMap<string, string>,
  fillable: ReadonlySet<string>,
  by: string,
  at: number,
): [string, unknown][] {
  const entries: [string, unknown][] = [
    ["category", pin.category],
    ["createdBy", by],
    // 만든 순서를 지킨다. 후보 목록이 만든 순서로 놓이기 때문이다.
    ["createdAt", pin.createdAt ?? at],
  ];
  if (pin.slot) {
    entries.push(["slot", true]);
    if (pin.slot.title !== "") {
      entries.push(["name", pin.slot.title]);
    }
    const choice = pin.slot.choice?.pinId;
    const chosen = choice === undefined ? undefined : ids.get(choice);
    if (choice !== undefined && chosen !== undefined && fillable.has(choice)) {
      entries.push(["choice", { pinId: chosen, by, at }]);
    }
  } else {
    if (pin.name !== undefined) {
      entries.push(["name", pin.name]);
    }
    if (pin.kind === "kakao") {
      // 장소 id와 사람이 친 검색어뿐이다. 위치는 넣지 않는다(결정 0007).
      entries.push([
        "kakao",
        { placeId: pin.kakao.placeId, query: pin.kakao.query },
      ]);
    } else if (pin.position !== null) {
      entries.push([
        "position",
        { lat: pin.position.lat, lng: pin.position.lng },
      ]);
    }
    if (pin.kind === "dropped" && pin.osm !== undefined) {
      // 해외 장소 검색으로 넣은 핀의 OpenStreetMap 장소 id(결정 0088). 위치를 몰라도 옮긴다.
      entries.push(["osm", pin.osm]);
    }
    if (pin.confirmed !== undefined) {
      entries.push(["confirmed", { by, at }]);
    }
  }
  if (pin.memo !== undefined) {
    entries.push(["memo", pin.memo]);
  }
  if (pin.sourceUrl !== undefined) {
    entries.push(["sourceUrl", pin.sourceUrl]);
  }
  if (pin.imageUrl !== undefined) {
    entries.push(["imageUrl", pin.imageUrl]);
  }
  if (pin.pricePerNight !== undefined) {
    entries.push(["pricePerNight", pin.pricePerNight]);
  }
  if (pin.stayMinutes !== undefined) {
    entries.push(["stayMinutes", pin.stayMinutes]);
  }
  if (pin.arriveAt !== undefined) {
    entries.push(["arriveAt", pin.arriveAt]);
  }
  return entries;
}

/** 옛 문서의 id → 복사본의 id. 복사본에 든 것만 있다 */
export interface TripCopyIds {
  pins: ReadonlyMap<string, string>;
  packing: ReadonlyMap<string, string>;
}

export interface TripCopyWriteOptions extends TripCopyOptions {
  /** 핀을 쓰기 전에 바꾼다. 견본 가져오기가 견본 검색의 장소를 직접 핀으로 바꾼다(결정 0102) */
  mapPin?: (pin: Pin) => Pin;
}

/**
 * 복사본을 빈 문서 `copy`에 쓴다. `source`는 읽기만 한다. 부르는 쪽이 `copy.transact` 안에서 부른다.
 * 복사본에 더 쓸 것이 있으면 돌려준 id로 잇는다(견본 가져오기, 결정 0102). 여행 복사는 `buildTripCopy`를 쓴다.
 */
export function writeTripCopy(
  source: Y.Doc,
  copy: Y.Doc,
  options: TripCopyWriteOptions,
): TripCopyIds {
  const { sourceDays, dayCount, participantId } = options;
  checkDays(sourceDays, "sourceDays");
  checkDays(dayCount, "dayCount");
  if (participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  const at = options.now ? options.now() : Date.now();
  const newId = options.newId ?? (() => crypto.randomUUID());

  const pins = readPins(source);
  const ids = new Map(pins.map((pin) => [pin.id, newId()]));
  if (new Set(ids.values()).size !== ids.size) {
    throw new Error("새 핀 id가 겹친다");
  }
  const fillable = new Set(pins.filter(canFillSlot).map((pin) => pin.id));
  const route = readRoute(source, sourceDays);
  const lodging = readLodging(source, sourceDays);
  const starts = readDayStarts(source, sourceDays);
  const packing = readPacking(source);
  const packingIds = new Map<string, string>();
  const mapPin = options.mapPin ?? ((pin: Pin) => pin);
  const templates = readSavedTemplates(source);

  const maps = tripMaps(copy);
  for (const original of pins) {
    const pin = mapPin(original);
    const id = ids.get(pin.id) as string;
    maps.pins.set(
      id,
      new Y.Map<unknown>(pinEntries(pin, ids, fillable, participantId, at)),
    );
  }

  // Day 안의 순서만 지킨다. 키는 새로 지어 같은 키가 겹친 항목도 풀어 둔다.
  for (const [day, list] of route.days) {
    if (day > dayCount) {
      continue;
    }
    const keys = generateNKeysBetween(null, null, list.length);
    list.forEach((pinId, index) => {
      maps.stops.set(ids.get(pinId) as string, {
        day,
        order: keys[index],
      });
    });
  }

  const nights = nightCountOf(dayCount);
  for (const [night, stay] of lodging.nights) {
    if (night <= nights) {
      maps.lodging.set(String(night), {
        pinId: ids.get(stay.pinId) as string,
        by: participantId,
        at,
      });
    }
  }

  for (const [day, minutes] of starts) {
    if (day <= dayCount) {
      maps.dayStarts.set(String(day), minutes);
    }
  }

  // 자리의 후보. 자리와 후보가 둘 다 살아 있고 후보가 될 수 있는 핀일 때만 옮긴다.
  const slots = new Set(pins.filter((pin) => pin.slot).map((pin) => pin.id));
  tripMaps(source).slotPicks.forEach((value, key) => {
    const [slotId, pinId, ...rest] = key.split(":");
    if (
      !slotId ||
      !pinId ||
      rest.length > 0 ||
      !slots.has(slotId) ||
      !fillable.has(pinId)
    ) {
      return;
    }
    maps.slotPicks.set(
      `${ids.get(slotId) as string}:${ids.get(pinId) as string}`,
      typeof value === "number" && Number.isFinite(value) ? value : at,
    );
  });

  // 사람이 적은 구간 시간(결정 0104). 두 장소를 모두 옮겼을 때만 새 id로 옮긴다.
  for (const [key, time] of readLegTimes(source)) {
    const pair = parseLegTimeKey(key);
    const from = pair && ids.get(pair.from);
    const to = pair && ids.get(pair.to);
    if (from && to) {
      maps.legTimes.set(
        legTimeKey(from, to),
        time.mode === null
          ? { minutes: time.minutes }
          : { minutes: time.minutes, mode: time.mode },
      );
    }
  }

  // 준비물은 글, 묶음, 순서, 개수만 옮긴다. 체크는 비우고, 사람에게 맡긴 것은 맡은 사람을 뺀다. 각자 챙길 것은 그대로다.
  // 전체 순서로 지은 키라서 묶음 안의 순서 키로 써도 순서가 같다(결정 0098).
  const keys = generateNKeysBetween(null, null, packing.length);
  packing.forEach((item, index) => {
    const id = newId();
    packingIds.set(item.id, id);
    maps.packingItems.set(id, { text: item.text, order: keys[index] });
    maps.packingPositions.set(id, { group: item.group, order: keys[index] });
    if (item.count > 1) {
      maps.packingCounts.set(id, item.count);
    }
    if (item.assignee === EACH) {
      maps.packingAssignees.set(id, EACH);
    }
  });

  // 저장한 틀은 이름, 카테고리, 블록을 그대로 옮긴다. 저장한 사람은 복사한 사람이고 시각은 옛 값이라 순서가 그대로다.
  for (const template of templates) {
    maps.pageTemplates.set(newId(), {
      name: template.name,
      ...(template.category === null ? {} : { category: template.category }),
      blocks: template.blocks,
      by: participantId,
      at: template.at ?? at,
    });
  }
  return { pins: ids, packing: packingIds };
}

/**
 * 지금 여행 문서로 새 여행의 복사본을 지어 Yjs 업데이트로 돌려준다. `source`는 읽기만 한다.
 * 돌려준 바이트를 저장해 두고 `applyTripCopy`로 넣는다. 다시 넣을 때도 같은 바이트를 쓴다.
 */
export function buildTripCopy(
  source: Y.Doc,
  options: TripCopyOptions,
): Uint8Array {
  const copy = new Y.Doc();
  try {
    copy.transact(() => {
      writeTripCopy(source, copy, options);
    });
    return Y.encodeStateAsUpdate(copy);
  } finally {
    copy.destroy();
  }
}

/** 복사본을 새 여행 문서에 넣는다. 같은 바이트를 몇 번 넣어도 결과가 같다. 바이트가 깨졌으면 던진다 */
export function applyTripCopy(doc: Y.Doc, update: Uint8Array): void {
  Y.applyUpdate(doc, update, TRIP_COPY_ORIGIN);
}

/** 복사하면 무엇이 들어가고 무엇이 빠지는지 센다 */
export function summarizeTripCopy(
  source: Y.Doc,
  sourceDays: number,
  dayCount: number,
): TripCopySummary {
  const route = readRoute(source, sourceDays);
  const overflowDays = [...route.days]
    .filter(([day, list]) => day > dayCount && list.length > 0)
    .map(([day]) => day)
    .sort((a, b) => a - b);
  const nights = nightCountOf(dayCount);
  return {
    pins: readPins(source).length,
    packing: readPacking(source).length,
    templates: readSavedTemplates(source).length,
    overflowDays,
    overflowStops: overflowDays.reduce(
      (sum, day) => sum + (route.days.get(day)?.length ?? 0),
      0,
    ),
    overflowNights: [...readLodging(source, sourceDays).nights.keys()].filter(
      (night) => night > nights,
    ),
  };
}
