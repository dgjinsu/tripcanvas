import * as Y from "yjs";
import { isLatLng, type LatLng } from "../geo/latLng";
import { snapshotPin, staleRecords } from "./deletedRecord";
import {
  commentKeyPrefix,
  slotPickPrefix,
  tripMaps,
  voteKeyPrefix,
  type WriteOrigin,
} from "./tripDoc";

export { isLatLng, type LatLng };

// 핀 필드와 규칙은 결정 0016의 '핀'과 '다른 맵의 핀 id', 읽기 규칙은 결정 0017을 따른다.
//
// `pins`에 있는 Y.Map은 모두 핀으로 읽는다. 그릴 수 없는 핀도 목록에 나오고 고치고 지울 수 있어야 한다.
// 지우기를 되돌리면 그사이 남이 고친 필드가 빠진 핀이 돌아올 수 있기 때문이다(결정 0017).
//
// 잘못된 입력(100자 넘는 글, 범위 밖 위치, 모르는 카테고리, 빈 장소 id나 검색어)은 RangeError를 던진다.
// 화면이 먼저 막아야 하는 값이라서 조용히 넘기지 않는다. 화면은 PIN_TEXT_MAX, isLatLng, isCategory로 먼저 확인한다.
// 없는 핀을 고치면 false를 돌려주고 아무것도 쓰지 않는다. 다른 사람이 막 지운 핀일 수 있어서 오류가 아니다.

export const CATEGORIES = [
  "lodging",
  "food",
  "cafe",
  "sight",
  "transport",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

/** 이름, 메모, 검색어는 앞뒤 공백을 지우고 이 길이까지 받는다. 길이는 JS 문자열 길이(UTF-16)로 센다. 입력칸의 maxLength와 같다. */
export const PIN_TEXT_MAX = 100;

/** 원본 링크와 미리보기 사진 주소는 이 길이까지 받는다. 더 긴 주소는 화면이 쓰지 않고 넘긴다(결정 0024). */
export const PIN_URL_MAX = 2000;

/**
 * OpenStreetMap 장소 id. `node/123`처럼 openstreetmap.org 주소의 뒷부분과 같다(결정 0088).
 * 해외 장소 검색으로 넣은 직접 핀에만 있다. 만들 때 한 번 쓰고 고치지 않는다.
 */
const OSM_ID = /^(node|way|relation)\/[1-9][0-9]{0,15}$/;

/** 1박 가격(원)은 0부터 이 값까지의 정수다. 숙소 하룻밤으로 이보다 비싼 값은 잘못 친 것으로 본다(결정 0026). */
export const PRICE_MAX = 100_000_000;

/** 머무는 시간(분)은 0부터 하루까지의 정수다(결정 0058). */
export const STAY_MAX = 1440;

/** 시각(자정부터 센 분)은 0부터 이 값까지의 정수다. 23시 59분이다 */
export const CLOCK_MAX = 1439;

/**
 * 확정. 값이 있으면 확정 핀이다. 확정한 사람과 시각은 모양이 틀리면 null이다.
 * 숙소 핀은 읽지 않는다. 숙소 확정은 `lodging`으로만 판단한다(결정 0005, 0021).
 */
export interface Confirmation {
  by: string | null;
  at: number | null;
}

/** 자리를 무엇으로 정했는지. 정한 사람과 시각은 모양이 틀리면 null이다 */
export interface SlotChoice {
  pinId: string;
  by: string | null;
  at: number | null;
}

/**
 * 투표 마감(결정 0097). 자리 핀의 필드 `voteEnds`와 최상위 맵 `voteEnds`의 값이다.
 * `endsAt`이 틀리면 마감이 없는 것으로 읽는다. 정한 사람과 시각은 모양이 틀리면 null이다
 */
export interface VoteEnd {
  /** 마감하는 때(UTC 밀리초) */
  endsAt: number;
  by: string | null;
  /** 정한 때(밀리초) */
  at: number | null;
}

/** Date가 나타낼 수 있는 가장 늦은 때(밀리초) */
const LATEST_MS = 8.64e15;

/** 마감 시각으로 읽을 수 있는 값. 1부터 `Date`의 끝(`LATEST_MS`)까지의 정수 밀리초다 */
export function isVoteEndTime(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= LATEST_MS
  );
}

/** 투표로 정할 자리(결정 0062) */
export interface PinSlot {
  /** 사람이 쓴 제목. 정한 뒤에는 핀 이름이 장소 이름이 되므로 따로 둔다 */
  title: string;
  /** 정한 장소. 없으면 아직 정하지 않았다 */
  choice: SlotChoice | null;
  /** 후보 핀 id. `readTripPins`만 채운다. 핀만 읽는 함수에서는 비어 있다 */
  picks: readonly string[];
  /** 투표 마감. 없으면 키가 없다(결정 0097) */
  ends?: VoteEnd;
}

/** 카카오 연결. 장소 id와 사람이 친 검색어만 둔다(결정 0007). */
export interface KakaoLink {
  placeId: string;
  query: string;
}

interface PinBase {
  id: string;
  /** 사람이 쓴 이름. 비어 있으면 없다 */
  name?: string;
  /** 모르는 값은 "other"로 읽는다 */
  category: Category;
  /** 만든 참여자 id. 없거나 틀리면 null이다 */
  createdBy: string | null;
  /** 만든 시각(밀리초). 없거나 틀리면 null이고 목록 맨 앞에 둔다 */
  createdAt: number | null;
  memo?: string;
  /** 없으면 후보다. 숙소 핀은 늘 없다 */
  confirmed?: Confirmation;
  /** 붙여 넣은 원본 링크. http·https 주소만 읽는다(결정 0024) */
  sourceUrl?: string;
  /** 링크 미리보기 사진의 원본 주소. http·https 주소만 읽는다 */
  imageUrl?: string;
  /** 1박 가격(원). 사람이 적는다. 0~PRICE_MAX의 정수만 읽는다(결정 0026) */
  pricePerNight?: number;
  /** 머무는 시간(분). 사람이 적는다. 0~STAY_MAX의 정수만 읽는다(결정 0058) */
  stayMinutes?: number;
  /** 방문 시각(자정부터 센 분). 사람이 적는다. 0~CLOCK_MAX의 정수만 읽는다(결정 0061) */
  arriveAt?: number;
  /** 있으면 장소가 아니라 투표로 정할 자리다. 늘 확정이고 위치가 없다(결정 0062) */
  slot?: PinSlot;
  /** 이 장소로 정한 자리의 핀 id. 저장하지 않고 `readTripPins`가 계산한다 */
  takenBy?: string;
}

/** 장소 검색으로 넣은 핀. 위치는 문서에 없고 화면이 검색어로 다시 찾는다. */
export interface KakaoPin extends PinBase {
  kind: "kakao";
  kakao: KakaoLink;
}

/**
 * 지도에 직접 찍은 핀. 카카오 핀이 아닌 핀은 모두 여기에 든다.
 * `position`이 null이면 지도에 그리지 못한다. 화면은 카카오 핀의 '위치를 찾지 못함'과 같은 자리에 둔다.
 */
export interface DroppedPin extends PinBase {
  kind: "dropped";
  position: LatLng | null;
  /**
   * 해외 장소 검색으로 넣었으면 그 OpenStreetMap 장소 id(결정 0088). 링크와 "이미 있음"에만 쓴다.
   * 위치와 이름은 문서에 있으니 다시 찾지 않는다. 사람이 핀을 옮겨도 그대로 둔다.
   */
  osm?: string;
}

/** 문서에서 읽은 핀. `kind`는 저장하지 않고 `kakao` 값이 올바른지로 계산한다. */
export type Pin = KakaoPin | DroppedPin;

/** 핀을 만드는 함수가 받는 맥락이다. `now`와 `newId`는 테스트에서 바꿔 끼운다. */
export interface PinWriteContext {
  participantId: string;
  origin: WriteOrigin;
  now?: () => number;
  newId?: () => string;
}

// --- 값 검사 ---

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isCategory(value: unknown): value is Category {
  return (
    typeof value === "string" &&
    (CATEGORIES as readonly string[]).includes(value)
  );
}

function readKakaoLink(value: unknown): KakaoLink | null {
  if (!isRecord(value)) {
    return null;
  }
  const { placeId, query } = value;
  if (typeof placeId !== "string" || placeId.trim() === "") {
    return null;
  }
  if (typeof query !== "string" || query.trim() === "") {
    return null;
  }
  return { placeId, query };
}

/**
 * http·https 절대 주소이고 PIN_URL_MAX자까지면 true다.
 * `javascript:`나 `data:` 같은 주소를 링크나 사진으로 쓰지 않게 쓸 때와 읽을 때 모두 본다.
 */
export function isWebUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > PIN_URL_MAX ||
    value.trim() !== value
  ) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** OpenStreetMap 장소 id 꼴이면 true다(결정 0088) */
export function isOsmId(value: unknown): value is string {
  return typeof value === "string" && OSM_ID.test(value);
}

/** 1박 가격으로 쓸 수 있는 값. 0~PRICE_MAX의 정수(원)다 */
export function isPrice(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= PRICE_MAX
  );
}

/** 시각으로 쓸 수 있는 값. 0~CLOCK_MAX의 정수(분)다 */
export function isClock(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= CLOCK_MAX
  );
}

/** 머무는 시간으로 쓸 수 있는 값. 0~STAY_MAX의 정수(분)다 */
export function isStayMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= STAY_MAX
  );
}

function checkUrl(value: string, field: string): string {
  if (!isWebUrl(value)) {
    throw new RangeError(
      `${field}: ${PIN_URL_MAX}자까지의 http·https 주소여야 한다`,
    );
  }
  return value;
}

function readText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** 앞뒤 공백을 지운 글. 비면 빈 문자열이다. 너무 길면 던진다. */
function cleanText(value: string, field: string): string {
  const text = value.trim();
  if (text.length > PIN_TEXT_MAX) {
    throw new RangeError(
      `${field}: 앞뒤 공백을 지우고 ${PIN_TEXT_MAX}자까지 쓸 수 있다`,
    );
  }
  return text;
}

function checkCategory(value: unknown): Category {
  if (!isCategory(value)) {
    throw new RangeError(`category: 모르는 값이다 (${String(value)})`);
  }
  return value;
}

/** 위치를 검사하고 lat, lng만 담은 새 객체로 돌려준다. 받은 객체의 다른 속성을 문서에 넣지 않는다. */
function checkLatLng(value: LatLng): LatLng {
  if (!isLatLng(value)) {
    throw new RangeError(
      "position: 위도 -90~90, 경도 -180~180의 숫자여야 한다",
    );
  }
  return { lat: value.lat, lng: value.lng };
}

// --- 읽기 ---

/** 핀의 Y.Map. 없거나 Y.Map이 아니면 null이다. collab 안에서만 쓴다 */
export function pinMapOf(doc: Y.Doc, pinId: string): Y.Map<unknown> | null {
  const value = tripMaps(doc).pins.get(pinId);
  return value instanceof Y.Map ? (value as Y.Map<unknown>) : null;
}

function toPin(id: string, value: unknown): Pin | null {
  // Y.Map이 아닌 값은 핀이 아니다. 동선 항목, 표, 숙소 확정이 이 id를 가리키면 고아로 본다.
  if (!(value instanceof Y.Map)) {
    return null;
  }
  const map = value as Y.Map<unknown>;
  const createdBy = map.get("createdBy");
  const createdAt = map.get("createdAt");
  const category = map.get("category");
  const base: PinBase = {
    id,
    category: isCategory(category) ? category : "other",
    createdBy:
      typeof createdBy === "string" && createdBy !== "" ? createdBy : null,
    createdAt:
      typeof createdAt === "number" && Number.isFinite(createdAt)
        ? createdAt
        : null,
  };
  const name = readText(map.get("name"));
  if (name !== undefined) {
    base.name = name;
  }
  const memo = readText(map.get("memo"));
  if (memo !== undefined) {
    base.memo = memo;
  }
  const sourceUrl = map.get("sourceUrl");
  if (isWebUrl(sourceUrl)) {
    base.sourceUrl = sourceUrl;
  }
  const imageUrl = map.get("imageUrl");
  if (isWebUrl(imageUrl)) {
    base.imageUrl = imageUrl;
  }
  const price = map.get("pricePerNight");
  if (isPrice(price)) {
    base.pricePerNight = price;
  }
  const stay = map.get("stayMinutes");
  if (isStayMinutes(stay)) {
    base.stayMinutes = stay;
  }
  const arriveAt = map.get("arriveAt");
  if (isClock(arriveAt)) {
    base.arriveAt = arriveAt;
  }
  if (map.get("slot") === true) {
    // 자리는 만들 때부터 동선에 있다. 확정을 따로 쓰지 않고 늘 확정으로 읽는다. 숙소는 밤마다 정하므로 자리가 될 수 없다.
    const ends = readVoteEnd(map.get("voteEnds"));
    return {
      ...base,
      category: base.category === "lodging" ? "other" : base.category,
      confirmed: { by: base.createdBy, at: base.createdAt },
      slot: {
        title: base.name ?? "",
        choice: readSlotChoice(map.get("choice")),
        picks: [],
        ...(ends ? { ends } : {}),
      },
      kind: "dropped",
      position: null,
    };
  }
  if (base.category !== "lodging") {
    const confirmed = readConfirmation(map.get("confirmed"));
    if (confirmed !== null) {
      base.confirmed = confirmed;
    }
  }

  if (map.has("kakao")) {
    const kakao = readKakaoLink(map.get("kakao"));
    if (kakao !== null) {
      return { ...base, kind: "kakao", kakao };
    }
    // `kakao` 키는 있는데 모양이 틀리면 위치 없는 직접 핀으로 읽는다. 지울 수 있게 목록에 둔다.
    // 카카오 핀에는 위치를 쓰지 않으므로 `position`이 있어도 믿지 않는다. movePin도 거절한다.
    return { ...base, kind: "dropped", position: null };
  }
  const position = map.get("position");
  const pin: DroppedPin = {
    ...base,
    kind: "dropped",
    position: isLatLng(position)
      ? { lat: position.lat, lng: position.lng }
      : null,
  };
  const osm = map.get("osm");
  if (isOsmId(osm)) {
    pin.osm = osm;
  }
  return pin;
}

/** `confirmed`에 값이 있으면 확정이다. 안의 모양이 틀려도 확정으로 읽고, 틀린 칸만 null로 둔다 */
function readConfirmation(value: unknown): Confirmation | null {
  if (value === undefined || value === null) {
    return null;
  }
  const record = isRecord(value) ? value : {};
  return {
    by: typeof record.by === "string" && record.by !== "" ? record.by : null,
    at:
      typeof record.at === "number" && Number.isFinite(record.at)
        ? record.at
        : null,
  };
}

function readSlotChoice(value: unknown): SlotChoice | null {
  if (!isRecord(value) || typeof value.pinId !== "string") {
    return null;
  }
  const { by = null, at = null } = readConfirmation(value) ?? {};
  return { pinId: value.pinId, by, at };
}

/** 투표 마감 값. `endsAt`이 틀리면 null이다(결정 0097) */
export function readVoteEnd(value: unknown): VoteEnd | null {
  if (!isRecord(value) || !isVoteEndTime(value.endsAt)) {
    return null;
  }
  const { by = null, at = null } = readConfirmation(value) ?? {};
  return { endsAt: value.endsAt, by, at };
}

function comparePins(a: Pin, b: Pin): number {
  const at = a.createdAt ?? Number.NEGATIVE_INFINITY;
  const bt = b.createdAt ?? Number.NEGATIVE_INFINITY;
  if (at !== bt) {
    return at < bt ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 핀을 만든 시각, id 순서로 돌려준다. `pins`의 값이 Y.Map이 아니면 건너뛴다. */
export function readPins(doc: Y.Doc): Pin[] {
  const pins: Pin[] = [];
  tripMaps(doc).pins.forEach((value, id) => {
    const pin = toPin(id, value);
    if (pin !== null) {
      pins.push(pin);
    }
  });
  return pins.sort(comparePins);
}

/** `pins`에 없거나 값이 Y.Map이 아니면 null이다. 동선, 표, 숙소 확정이 가리키는 핀이 살아 있는지도 이것으로 본다. */
export function readPin(doc: Y.Doc, pinId: string): Pin | null {
  return toPin(pinId, tripMaps(doc).pins.get(pinId));
}

/** 같은 장소 id의 카카오 핀. 검색 결과를 추가하기 전에 중복을 알리는 데 쓴다. */
export function findPinsByPlaceId(doc: Y.Doc, placeId: string): KakaoPin[] {
  return readPins(doc).filter(
    (pin): pin is KakaoPin =>
      pin.kind === "kakao" && pin.kakao.placeId === placeId,
  );
}

/**
 * 검색 결과와 견줄 장소 id. 카카오 핀은 카카오 장소 id, 해외 장소 검색으로 넣은 직접 핀은 OpenStreetMap 장소 id다.
 * 카카오 id는 숫자뿐이고 OpenStreetMap id에는 `/`가 있어 겹치지 않는다. 둘 다 아니면 null이다.
 */
export function pinPlaceKey(pin: Pin): string | null {
  if (pin.kind === "kakao") {
    return pin.kakao.placeId;
  }
  return pin.osm ?? null;
}

/** 새 핀의 장소 id. `pinPlaceKey`와 같은 값이다 */
export function newPinPlaceKey(input: NewPin): string | null {
  return input.kakao?.placeId ?? input.osm ?? null;
}

/** 같은 OpenStreetMap 장소의 직접 핀 모두. 동시에 넣으면 여럿일 수 있다(결정 0088). */
export function findPinsByOsmId(doc: Y.Doc, osm: string): DroppedPin[] {
  return readPins(doc).filter(
    (pin): pin is DroppedPin => pin.kind === "dropped" && pin.osm === osm,
  );
}

/**
 * 핀이나 핀 필드가 바뀌면 부른다. 내 변경과 다른 사람의 변경 모두에 불린다.
 * 트랜잭션 하나에 한 번 불린다. 끄는 함수를 돌려준다.
 */
export function observePins(doc: Y.Doc, listener: () => void): () => void {
  const pins = tripMaps(doc).pins;
  const handler = () => listener();
  pins.observeDeep(handler);
  return () => pins.unobserveDeep(handler);
}

// --- 만들기 ---

interface NewPinFields {
  category?: Category;
  name?: string;
  /** 붙여 넣은 원본 링크(F-11). http·https 주소 */
  sourceUrl?: string;
  /** 링크 미리보기 사진 주소(F-11). http·https 주소 */
  imageUrl?: string;
}

/**
 * 새 핀 하나. `kakao`와 `position` 중 하나만 있다.
 * `osm`은 해외 장소 검색 결과로 만든 직접 핀에만 붙인다(결정 0088).
 */
export type NewPin = NewPinFields &
  (
    | {
        kakao: { placeId: string; query: string };
        position?: never;
        osm?: never;
      }
    | { position: LatLng; osm?: string; kakao?: never }
  );

/** 입력을 검사하고 새 핀 Y.Map에 넣을 필드를 만든다. 잘못된 입력은 RangeError다. */
function pinEntries(
  input: NewPin,
  ctx: PinWriteContext,
  createdAt: number,
): [string, unknown][] {
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  let link: [string, unknown];
  if (input.kakao !== undefined) {
    if (input.kakao.placeId.trim() === "") {
      throw new RangeError("placeId: 비어 있다");
    }
    const query = cleanText(input.kakao.query, "query");
    if (query === "") {
      throw new RangeError("query: 비어 있다");
    }
    link = ["kakao", { placeId: input.kakao.placeId, query }];
  } else {
    link = ["position", checkLatLng(input.position)];
  }
  if (input.osm !== undefined && !isOsmId(input.osm)) {
    throw new RangeError("osm: node/123, way/123, relation/123 꼴이어야 한다");
  }
  const category = checkCategory(input.category ?? "other");
  const name = cleanText(input.name ?? "", "name");
  const entries: [string, unknown][] = [
    link,
    ["category", category],
    ["createdBy", ctx.participantId],
    ["createdAt", createdAt],
  ];
  if (name !== "") {
    entries.push(["name", name]);
  }
  if (input.sourceUrl !== undefined) {
    entries.push(["sourceUrl", checkUrl(input.sourceUrl, "sourceUrl")]);
  }
  if (input.imageUrl !== undefined) {
    entries.push(["imageUrl", checkUrl(input.imageUrl, "imageUrl")]);
  }
  if (input.osm !== undefined) {
    entries.push(["osm", input.osm]);
  }
  return entries;
}

/**
 * 핀 여러 개를 한 트랜잭션에서 만들고 새 핀 id를 같은 순서로 돌려준다. 되돌리기 한 번에 모두 사라진다.
 * 하나라도 입력이 잘못되면 아무것도 쓰지 않고 던진다.
 */
export function createPins(
  doc: Y.Doc,
  inputs: readonly NewPin[],
  ctx: PinWriteContext,
): string[] {
  const pins = tripMaps(doc).pins;
  const createdAt = ctx.now ? ctx.now() : Date.now();
  // 모두 검사한 뒤에 쓴다. 중간에 던져서 반쯤 쓴 트랜잭션이 남지 않게 한다.
  const prepared = inputs.map((input) => {
    const id = ctx.newId ? ctx.newId() : crypto.randomUUID();
    // 핀 Y.Map은 새 id로 만들 때만 넣는다. 이미 있는 키에 넣으면 동시에 넣은 쪽이 통째로 사라진다.
    if (pins.has(id)) {
      throw new Error(`이미 있는 핀 id다 (${id})`);
    }
    return { id, entries: pinEntries(input, ctx, createdAt) };
  });
  if (new Set(prepared.map((p) => p.id)).size !== prepared.length) {
    throw new Error("핀 id가 겹친다");
  }
  if (prepared.length > 0) {
    doc.transact(() => {
      for (const { id, entries } of prepared) {
        pins.set(id, new Y.Map<unknown>(entries));
      }
    }, ctx.origin);
  }
  return prepared.map((p) => p.id);
}

/** 핀 하나를 만들고 새 핀 id를 돌려준다. 검색 결과로 만드는 핀은 `places/placePin.ts`의 `placePinInput`으로 짓는다 */
export function createPin(
  doc: Y.Doc,
  input: NewPin,
  ctx: PinWriteContext,
): string {
  const [id] = createPins(doc, [input], ctx);
  return id as string;
}

const insertPin = createPin;

/**
 * 장소 검색 결과로 카카오 핀을 만들고 새 핀 id를 돌려준다. 검색어는 사람이 친 말 그대로다. 앞뒤 공백만 지운다.
 * `name`에는 사람이 직접 친 이름만 넘긴다. 검색 결과의 장소 이름을 미리 채워 넘기지 않는다(결정 0007).
 */
export function createKakaoPin(
  doc: Y.Doc,
  input: { placeId: string; query: string } & NewPinFields,
  ctx: PinWriteContext,
): string {
  const { placeId, query, ...fields } = input;
  return insertPin(doc, { ...fields, kakao: { placeId, query } }, ctx);
}

/**
 * 지도에 찍은 자리에 직접 핀을 만들고 새 핀 id를 돌려준다.
 * 해외 장소 검색 결과면 `osm`과 검색 결과의 이름을 함께 넘긴다. OpenStreetMap 값은 저장해도 된다(결정 0087).
 */
export function createDroppedPin(
  doc: Y.Doc,
  input: { position: LatLng; osm?: string } & NewPinFields,
  ctx: PinWriteContext,
): string {
  return insertPin(doc, input, ctx);
}

// --- 고치기 ---

/** 빈 글이면 키를 지운다. 핀이 있으면 true다. 값이 같으면 쓰지 않는다. */
function setPinText(
  doc: Y.Doc,
  pinId: string,
  field: "name" | "memo",
  value: string,
  origin: WriteOrigin,
): boolean {
  const text = cleanText(value, field);
  const pin = pinMapOf(doc, pinId);
  if (pin === null) {
    return false;
  }
  if (text === "" ? !pin.has(field) : pin.get(field) === text) {
    return true;
  }
  doc.transact(() => {
    if (text === "") {
      pin.delete(field);
    } else {
      pin.set(field, text);
    }
  }, origin);
  return true;
}

/** 이름을 바꾼다. 빈 이름이면 키를 지운다. 핀이 없으면 false다. */
export function renamePin(
  doc: Y.Doc,
  pinId: string,
  name: string,
  origin: WriteOrigin,
): boolean {
  return setPinText(doc, pinId, "name", name, origin);
}

/** 한 줄 메모를 바꾼다. 빈 메모면 키를 지운다. 핀이 없으면 false다. */
export function setPinMemo(
  doc: Y.Doc,
  pinId: string,
  memo: string,
  origin: WriteOrigin,
): boolean {
  return setPinText(doc, pinId, "memo", memo, origin);
}

/**
 * 1박 가격(원)을 바꾼다. null이면 키를 지운다. 핀이 없으면 false다. 값이 같으면 쓰지 않는다.
 * 숙소가 아닌 핀에도 쓸 수 있다. 카테고리를 잠깐 바꿨다 돌려도 가격이 남게 하려고다.
 */
export function setPinPrice(
  doc: Y.Doc,
  pinId: string,
  price: number | null,
  origin: WriteOrigin,
): boolean {
  if (price !== null && !isPrice(price)) {
    throw new RangeError(
      `pricePerNight: 0~${PRICE_MAX}의 정수이거나 null이어야 한다`,
    );
  }
  const pin = pinMapOf(doc, pinId);
  if (pin === null) {
    return false;
  }
  if (
    price === null
      ? !pin.has("pricePerNight")
      : pin.get("pricePerNight") === price
  ) {
    return true;
  }
  doc.transact(() => {
    if (price === null) {
      pin.delete("pricePerNight");
    } else {
      pin.set("pricePerNight", price);
    }
  }, origin);
  return true;
}

/** 카테고리를 바꾼다. 핀이 없으면 false다. */
export function setPinCategory(
  doc: Y.Doc,
  pinId: string,
  category: Category,
  origin: WriteOrigin,
): boolean {
  const value = checkCategory(category);
  const pin = pinMapOf(doc, pinId);
  if (pin === null) {
    return false;
  }
  // 자리는 숙소가 될 수 없다. 숙소는 밤마다 `lodging`으로 정한다(결정 0062).
  if (value === "lodging" && readPin(doc, pinId)?.slot) {
    return false;
  }
  if (pin.get("category") !== value) {
    doc.transact(() => pin.set("category", value), origin);
  }
  return true;
}

/**
 * 직접 핀을 옮긴다. 손을 뗄 때 한 번만 부른다. 끄는 동안의 위치는 접속 상태의 `drag`로만 보낸다.
 * 위도와 경도는 한 값으로 통째로 쓴다. 위치가 없는 직접 핀에도 쓸 수 있다.
 * 핀이 없거나 자리이거나 `kakao` 키가 있으면(모양이 틀려도) false다.
 */
export function movePin(
  doc: Y.Doc,
  pinId: string,
  position: LatLng,
  origin: WriteOrigin,
): boolean {
  const next = checkLatLng(position);
  const pin = pinMapOf(doc, pinId);
  if (pin === null || pin.has("kakao") || pin.get("slot") === true) {
    return false;
  }
  const current = pin.get("position");
  if (
    isLatLng(current) &&
    current.lat === next.lat &&
    current.lng === next.lng
  ) {
    return true;
  }
  doc.transact(() => pin.set("position", next), origin);
  return true;
}

// --- 지우기 ---

/** 핀을 지우는 사람. 지운 기록에 남긴다(결정 0078) */
export interface DeleteContext {
  participantId: string;
  origin: WriteOrigin;
  now?: () => number;
}

/**
 * 핀과 그 핀의 동선 항목, 숙소 확정, 표, 댓글을 한 트랜잭션에서 지운다. 되돌리면 모두 돌아온다.
 * 같은 트랜잭션에서 지운 것을 `deletedPins`에 한 값으로 남기고, 30일 지났거나 200개를 넘은 기록을 버린다(결정 0078).
 * 동시에 다른 사람이 그 핀에 쓴 항목은 남는다(고아). 읽는 쪽이 readPin으로 걸러 낸다.
 * 핀이 없거나 값이 Y.Map이 아니면 false고 아무것도 지우지 않는다.
 */
export function deletePin(
  doc: Y.Doc,
  pinId: string,
  ctx: DeleteContext,
): boolean {
  if (ctx.participantId === "") {
    throw new RangeError("participantId: 비어 있다");
  }
  const maps = tripMaps(doc);
  const { pins, stops, votes, lodging, comments, slotPicks, deletedPins } =
    maps;
  // Y.Map이 아닌 값은 핀이 아니므로 지우지 않는다. 그것을 가리키는 항목은 읽는 쪽이 고아로 거른다.
  const pinMap = pinMapOf(doc, pinId);
  if (pinMap === null) {
    return false;
  }
  const now = ctx.now ? ctx.now() : Date.now();
  const votePrefix = voteKeyPrefix(pinId);
  const commentPrefix = commentKeyPrefix(pinId);
  doc.transact(() => {
    // 지우기 전에 모은다. 지운 것과 같은 것을 담아야 되살릴 때 그대로 돌아온다.
    const record = snapshotPin(maps, pinId, pinMap, ctx.participantId, now);
    pins.delete(pinId);
    // 동선 항목은 핀 id가 키다(결정 0021).
    if (stops.has(pinId)) {
      stops.delete(pinId);
    }
    for (const [night, value] of Array.from(lodging.entries())) {
      if (isRecord(value) && value.pinId === pinId) {
        lodging.delete(night);
      }
    }
    for (const key of Array.from(votes.keys())) {
      if (key.startsWith(votePrefix)) {
        votes.delete(key);
      }
    }
    for (const key of Array.from(comments.keys())) {
      if (key.startsWith(commentPrefix)) {
        comments.delete(key);
      }
    }
    // 자리를 지우면 그 자리의 후보가, 장소를 지우면 그 장소를 후보로 둔 것이 사라진다. 장소 핀은 남는다.
    for (const key of Array.from(slotPicks.keys())) {
      if (key.startsWith(slotPickPrefix(pinId)) || key.endsWith(`:${pinId}`)) {
        slotPicks.delete(key);
      }
    }
    // 이 장소로 정한 자리는 다시 정할 자리가 된다.
    for (const value of pins.values()) {
      if (value instanceof Y.Map) {
        const choice: unknown = value.get("choice");
        if (isRecord(choice) && choice.pinId === pinId) {
          value.delete("choice");
        }
      }
    }
    // 기록은 한 값으로 통째로 쓴다. 핀 id마다 맵을 두지 않는다(원칙 4).
    deletedPins.set(pinId, record);
    for (const key of staleRecords(maps, now)) {
      deletedPins.delete(key);
    }
  }, ctx.origin);
  return true;
}
