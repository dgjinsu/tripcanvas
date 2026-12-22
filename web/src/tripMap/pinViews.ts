// 여행 지도에 그릴 핀과 목록 줄을 만든다. React와 지도 없이 계산만 한다.
// 카카오 핀의 이름·위치는 화면 메모리에서 찾은 값(PlaceLookup)으로만 채운다(결정 0007).
import type { Place } from "../api/endpoints";
import { dayLodging, type Lodging, type LodgingState } from "../collab/lodging";
import { pinPlaceKey, type Category, type Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import type { Voter } from "../collab/votes";
import type { LatLng } from "../geo/latLng";
import type { PinView } from "../map/pinView";
import type { RemoteDrag } from "../presence/awareness";
import { dayColor } from "../trip/dayColors";
import { formatWon } from "../trip/price";
import { NO_COMMENTS, type CommentCount } from "./commentsSeen";
import { candidatesText, slotTitle } from "./decisions";

/** 카카오 핀을 다시 찾은 결과. 화면 메모리에만 둔다 */
export type PlaceLookup =
  | { status: "loading" }
  | { status: "found"; place: Place }
  | { status: "missing" }
  | { status: "error" };

/** 검색 미리보기 핀 id. 문서의 핀 id(UUID)와 겹치지 않는다 */
export const PREVIEW_PREFIX = "preview:";

export function previewPinId(placeId: string): string {
  return `${PREVIEW_PREFIX}${placeId}`;
}

export function isPreviewPinId(id: string): boolean {
  return id.startsWith(PREVIEW_PREFIX);
}

/** 위치를 못 찾았거나 아직 찾는 중인 핀의 상태. 아직 정하지 않은 자리는 위치가 없는 것이 맞으므로 "ok"다 */
export type PinLocated = "ok" | "loading" | "missing" | "error";

/** 목록에 적는 위치 상태. 찾았으면 적지 않는다 */
export const LOCATED_TEXT: Record<Exclude<PinLocated, "ok">, string> = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
};

/** 아직 정하지 않은 자리인지(결정 0062). 정한 자리는 그 장소처럼 다룬다 */
export function isOpenSlot(pin: Pin): boolean {
  return pin.slot !== undefined && pin.slot.choice === null;
}

/** 핀의 지금 위치. 직접 핀은 문서의 위치, 카카오 핀은 찾은 위치다 */
export function pinPosition(
  pin: Pin,
  places: ReadonlyMap<string, PlaceLookup>,
): LatLng | null {
  if (pin.kind === "dropped") {
    return pin.position;
  }
  const lookup = places.get(pin.kakao.placeId);
  return lookup?.status === "found"
    ? { lat: lookup.place.lat, lng: lookup.place.lng }
    : null;
}

export function pinLocated(
  pin: Pin,
  places: ReadonlyMap<string, PlaceLookup>,
): PinLocated {
  if (pin.kind === "dropped") {
    return pin.position || isOpenSlot(pin) ? "ok" : "missing";
  }
  const lookup = places.get(pin.kakao.placeId);
  if (!lookup || lookup.status === "loading") {
    return "loading";
  }
  return lookup.status === "found" ? "ok" : lookup.status;
}

/** 찾은 장소. 카카오 핀이고 찾았을 때만 있다 */
export function foundPlace(
  pin: Pin,
  places: ReadonlyMap<string, PlaceLookup>,
): Place | null {
  if (pin.kind !== "kakao") {
    return null;
  }
  const lookup = places.get(pin.kakao.placeId);
  return lookup?.status === "found" ? lookup.place : null;
}

/** 핀 이름. 사람이 쓴 이름, 찾은 이름, 검색어 순서로 있는 것을 쓴다(docs/realtime.md) */
export function pinLabel(
  pin: Pin,
  places: ReadonlyMap<string, PlaceLookup>,
): string {
  if (isOpenSlot(pin)) {
    return slotTitle(pin);
  }
  if (pin.name) {
    return pin.name;
  }
  if (pin.kind === "kakao") {
    return foundPlace(pin, places)?.name ?? pin.kakao.query;
  }
  return "이름 없는 장소";
}

/**
 * 핀의 상태. 숙소 핀은 확정 필드를 읽지 않고 `lodging`으로 판단한다(결정 0021).
 * `lodgingStates`를 주지 않으면 숙소 핀은 후보다. 자리에 정한 장소는 확정으로 본다(결정 0062).
 */
export type PinStatus = "candidate" | "confirmed";

export function pinStatus(
  pin: Pin,
  lodgingStates?: ReadonlyMap<string, LodgingState>,
): PinStatus {
  if (pin.category === "lodging") {
    return lodgingStates?.get(pin.id)?.status === "confirmed"
      ? "confirmed"
      : "candidate";
  }
  return pin.confirmed || pin.takenBy !== undefined ? "confirmed" : "candidate";
}

/** 지도 이름표. 후보는 표 수를 붙이고, 숙소 후보는 1박 가격도 붙인다(design-rules.md의 '핀') */
function mapLabel(
  pin: Pin,
  label: string,
  votes: number,
  status: PinStatus,
): string {
  if (status !== "candidate") {
    return label;
  }
  const parts = [label];
  if (pin.category === "lodging" && pin.pricePerNight !== undefined) {
    parts.push(formatWon(pin.pricePerNight));
  }
  if (votes > 0) {
    parts.push(`${votes}표`);
  }
  return parts.join(" · ");
}

type PinLook = Pick<PinView, "kind" | "dayColor" | "number" | "rejected">;

function pinLook(
  pin: Pin,
  route: Route,
  lodgingStates: ReadonlyMap<string, LodgingState>,
): PinLook {
  if (pin.category === "lodging") {
    const state = lodgingStates.get(pin.id);
    if (state?.status === "confirmed") {
      return { kind: "stay" };
    }
    return {
      kind: "lodging",
      ...(state?.status === "rejected" ? { rejected: true } : {}),
    };
  }
  if (!pin.confirmed) {
    return { kind: "candidate" };
  }
  const day = route.dayOf.get(pin.id);
  if (day === undefined) {
    return { kind: "confirmed" };
  }
  const number = (route.days.get(day) ?? []).indexOf(pin.id) + 1;
  return { kind: "stop", dayColor: dayColor(day), number };
}

/**
 * Day를 골랐을 때 지도에 남길 핀인지 보는 함수. 그 Day의 장소와 시작·끝 숙소만 남긴다(결정 0071).
 * 그 Day에 그릴 장소가 아직 없으면 어느 Day에도 들지 않은 핀을 남긴다. 지도가 비면 넣을 곳을 고를 수 없다.
 */
function dayFilter(
  day: number,
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  route: Route,
  lodging: Lodging | null,
  lodgingStates: ReadonlyMap<string, LodgingState>,
): (pin: Pin) => boolean {
  const ends = lodging ? dayLodging(lodging, day) : null;
  const ids = new Set<string | null>([
    ...(route.days.get(day) ?? []),
    ends?.start ?? null,
    ends?.end ?? null,
  ]);
  // 아직 찾는 중인 장소는 곧 그릴 것으로 본다. 후보가 잠깐 나왔다 사라지지 않게 한다.
  const drawable = (pin: Pin) =>
    pinPosition(pin, places) !== null || pinLocated(pin, places) === "loading";
  if (pins.some((pin) => ids.has(pin.id) && drawable(pin))) {
    return (pin) => ids.has(pin.id);
  }
  return (pin) =>
    !route.dayOf.has(pin.id) &&
    lodgingStates.get(pin.id)?.status !== "confirmed";
}

/**
 * Day를 골랐어도 지도에 남길, 지금 보고 있는 핀(결정 0071).
 * 연 카드의 핀, 내가 끄는 핀, 펼친 자리의 후보, 숙소 비교를 여는 동안의 숙소, 내가 따라가는 사람이 연 핀이다.
 * 끄는 핀을 빼면 남이 그사이 Day를 바꿀 때 핀이 사라지고 끌기가 버려진다.
 */
export function watchedPins({
  pins,
  openId,
  dragId,
  slotId,
  lodging,
  leaderPins,
}: {
  pins: readonly Pin[];
  openId: string | null;
  /** 내가 끄는 핀 */
  dragId: string | null;
  /** 카드나 '정할 것'에서 펼친 자리 */
  slotId: string | null;
  /** 숙소 비교를 열었는지 */
  lodging: boolean;
  /** 내가 따라가는 사람이 연 핀들 */
  leaderPins: readonly string[];
}): Set<string> {
  const ids = new Set([
    ...(pins.find((pin) => pin.id === slotId)?.slot?.picks ?? []),
    ...leaderPins,
  ]);
  for (const id of [openId, dragId]) {
    if (id !== null) {
      ids.add(id);
    }
  }
  for (const pin of lodging ? pins : []) {
    if (pin.category === "lodging") {
      ids.add(pin.id);
    }
  }
  return ids;
}

/** 비어 있는 동선. 테스트와 아직 읽지 않은 화면이 쓴다 */
export const EMPTY_ROUTE: Route = {
  days: new Map(),
  unscheduled: [],
  dayOf: new Map(),
};

export interface PinViewInput {
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  /** 남이 끄는 핀. 핀 id → 지금 위치 */
  drags: ReadonlyMap<string, RemoteDrag>;
  /** 남이 고른 핀. 핀 id → 고른 사람 색 */
  selections: ReadonlyMap<string, string>;
  /** 검색 결과. 아직 넣지 않은 장소를 점선 핀으로 그린다 */
  /** 점선 미리보기. 검색 결과와 붙여넣기에서 고른 장소, 사진으로 찾은 자리다 */
  previews: readonly Pick<Place, "placeId" | "name" | "lat" | "lng">[];
  /** 편집 권한이면 직접 핀을 끌 수 있다 */
  canEdit: boolean;
  /** 핀 id → 투표한 사람들 */
  votes?: ReadonlyMap<string, readonly Voter[]>;
  /** 확정 핀의 Day와 순서 */
  route?: Route;
  /** 고른 Day. 이 Day의 핀만 그린다. 전체와 후보 탭이면 null이다 */
  focusDay?: number | null;
  /** Day를 골랐어도 그릴 핀. 카드를 연 핀, 펼친 자리의 후보처럼 지금 보고 있는 것이다. 묶지도 않는다 */
  keep?: ReadonlySet<string>;
  /** 내가 카드를 열어 둔 핀. 이름표를 보여 준다 */
  openId?: string | null;
  /** 밤마다 정한 숙소 */
  lodging?: Lodging | null;
  /** 숙소 핀의 확정·후보·탈락 */
  lodgingStates?: ReadonlyMap<string, LodgingState>;
  /** 지도에 숙소 핀만 그린다(F-13의 '숙소만 보기'). 고른 Day와 상관없이 모든 숙소를 그린다 */
  onlyLodging?: boolean;
  /** 동선 중심 점. 있으면 누를 수 없는 점으로 그린다 */
  center?: LatLng | null;
}

/** 동선 중심 점의 뷰 id. 문서의 핀 id(UUID)와 겹치지 않는다 */
export const CENTER_PIN_ID = "center:route";

/**
 * 지도에 그릴 핀. 위치를 모르는 핀은 뺀다(목록에 '위치를 찾지 못함'으로 남는다).
 * 남이 끄는 직접 핀은 문서 위치 대신 끄는 위치에 흐리게 그린다(결정 0016).
 * 이미 핀이 된 장소는 미리보기로 다시 그리지 않는다.
 * 자리에 정한 장소는 자리가 같은 곳에 그리므로 따로 그리지 않는다(결정 0062).
 * `전체`와 `후보`에서는 후보와 숙소 후보를 묶어도 된다고 적는다(결정 0074). 동선 번호, 정한 숙소,
 * Day가 없는 확정 핀, 지금 보고 있는 핀(`keep`, 연 카드), 남이 끄는 핀, 검색 미리보기는 묶지 않는다.
 */
export function buildPinViews({
  pins,
  places,
  drags,
  selections,
  previews,
  canEdit,
  votes = new Map(),
  route = EMPTY_ROUTE,
  focusDay = null,
  keep = new Set(),
  openId = null,
  lodging = null,
  lodgingStates = new Map(),
  onlyLodging = false,
  center = null,
}: PinViewInput): PinView[] {
  const views: PinView[] = [];
  const pinnedPlaces = new Set<string>();
  const inDay =
    focusDay === null || onlyLodging
      ? () => true
      : dayFilter(focusDay, pins, places, route, lodging, lodgingStates);
  for (const pin of pins) {
    if (!inDay(pin) && !keep.has(pin.id)) {
      continue;
    }
    const placeKey = pinPlaceKey(pin);
    if (placeKey !== null) {
      pinnedPlaces.add(placeKey);
    }
    if (onlyLodging && pin.category !== "lodging") {
      continue;
    }
    if (pin.takenBy !== undefined && pin.confirmed === undefined) {
      continue;
    }
    const drag = pin.kind === "dropped" ? drags.get(pin.id) : undefined;
    const position = drag?.position ?? pinPosition(pin, places);
    if (!position) {
      continue;
    }
    const selectedColor = selections.get(pin.id);
    const look = pinLook(pin, route, lodgingStates);
    views.push({
      id: pin.id,
      position,
      category: pin.category,
      label: mapLabel(
        pin,
        pinLabel(pin, places),
        votes.get(pin.id)?.length ?? 0,
        pinStatus(pin, lodgingStates),
      ),
      ...look,
      ...(pin.id === openId ? { open: true } : {}),
      ...(drag ? { ghost: true } : {}),
      ...(selectedColor ? { selectedColor } : {}),
      ...(canEdit && pin.kind === "dropped" && !pin.slot
        ? { draggable: true }
        : {}),
      ...(focusDay === null &&
      (look.kind === "candidate" || look.kind === "lodging") &&
      !keep.has(pin.id) &&
      pin.id !== openId &&
      !drag
        ? { clusterable: true }
        : {}),
    });
  }
  for (const place of previews) {
    if (pinnedPlaces.has(place.placeId)) {
      continue;
    }
    views.push({
      id: previewPinId(place.placeId),
      position: { lat: place.lat, lng: place.lng },
      category: "other",
      label: place.name ?? "",
      kind: "preview",
    });
  }
  if (center) {
    views.push({
      id: CENTER_PIN_ID,
      position: center,
      category: "other",
      label: "동선 중심",
      kind: "center",
    });
  }
  return views;
}

export interface PinRow {
  id: string;
  label: string;
  category: Category;
  /** 한 줄 메모. 없으면 null이다 */
  memo: string | null;
  located: PinLocated;
  /** 카카오 핀이면 장소 id. 다시 찾기에 쓴다 */
  placeId: string | null;
  status: PinStatus;
  /** 투표한 참여자 id. 먼저 투표한 사람부터 */
  voters: string[];
  /** 댓글 수와 안 읽음(결정 0059) */
  comments: CommentCount;
  /** 투표로 정할 자리면 있다. 정했으면 `open`이 false고 `note`는 자리 제목이다(결정 0062) */
  slot: { open: boolean; note: string } | null;
  /** 해외 장소 검색으로 넣은 핀의 OpenStreetMap 장소 id. 영업시간을 찾는다(결정 0105) */
  osm?: string;
}

function toRow(
  pin: Pin,
  places: ReadonlyMap<string, PlaceLookup>,
  votes: ReadonlyMap<string, readonly Voter[]>,
  lodgingStates?: ReadonlyMap<string, LodgingState>,
  comments?: ReadonlyMap<string, CommentCount>,
): PinRow {
  return {
    id: pin.id,
    label: pinLabel(pin, places),
    category: pin.category,
    memo: pin.memo ?? null,
    located: pinLocated(pin, places),
    placeId: pin.kind === "kakao" ? pin.kakao.placeId : null,
    status: pinStatus(pin, lodgingStates),
    voters: (votes.get(pin.id) ?? []).map((v) => v.participantId),
    comments: comments?.get(pin.id) ?? NO_COMMENTS,
    slot: pin.slot
      ? isOpenSlot(pin)
        ? {
            open: true,
            note: `정할 자리 · ${pin.slot.picks.length === 0 ? "후보 없음" : candidatesText(pin.slot.picks, votes)}`,
          }
        : { open: false, note: slotTitle(pin) }
      : null,
    ...(pin.kind === "dropped" && pin.osm !== undefined
      ? { osm: pin.osm }
      : {}),
  };
}

/** 모든 핀의 줄. 문서 순서(만든 시각 순)를 그대로 둔다 */
export function buildPinRows(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  votes: ReadonlyMap<string, readonly Voter[]> = new Map(),
): PinRow[] {
  return pins.map((pin) => toRow(pin, places, votes));
}

/**
 * 후보 목록 줄. 확정 핀은 빼고 득표순으로 둔다. 표가 같으면 문서 순서(만든 시각 순)다.
 * 숙소 핀은 `lodging`으로 확정한 것만 뺀다. 탈락한 숙소도 후보로 남는다(docs/product.md의 '숙소 규칙').
 */
export function buildCandidateRows(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  votes: ReadonlyMap<string, readonly Voter[]>,
  lodgingStates?: ReadonlyMap<string, LodgingState>,
  comments?: ReadonlyMap<string, CommentCount>,
): PinRow[] {
  const rows = pins
    .filter((pin) => pinStatus(pin, lodgingStates) === "candidate")
    .map((pin) => toRow(pin, places, votes, lodgingStates, comments));
  // Array.prototype.sort는 안정 정렬이라 표가 같으면 문서 순서가 남는다.
  return rows.sort((a, b) => b.voters.length - a.voters.length);
}

/** 확정 핀의 줄. `ids`의 순서를 따른다. 없는 핀 id는 건너뛴다 */
export function buildRowsFor(
  ids: readonly string[],
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  votes: ReadonlyMap<string, readonly Voter[]>,
  lodgingStates?: ReadonlyMap<string, LodgingState>,
  comments?: ReadonlyMap<string, CommentCount>,
): PinRow[] {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  return ids.flatMap((id) => {
    const pin = byId.get(id);
    return pin ? [toRow(pin, places, votes, lodgingStates, comments)] : [];
  });
}

/**
 * 득표 1위가 둘 이상이면 그 줄들. 아니면 빈 배열이다.
 * 자동으로 정하지 않고 "동점이에요"로 알리기만 한다(docs/product.md의 '투표와 확정 규칙').
 * `rows`는 buildCandidateRows처럼 득표순이어야 한다.
 */
export function findTie(rows: readonly PinRow[]): PinRow[] {
  const top = rows[0]?.voters.length ?? 0;
  if (top === 0) {
    return [];
  }
  const tied = rows.filter((row) => row.voters.length === top);
  return tied.length >= 2 ? tied : [];
}

/** 처음 지도를 맞출 때 쓰는 위치들 */
export function drawablePositions(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): LatLng[] {
  return pins.flatMap((pin) => {
    const position = pinPosition(pin, places);
    return position ? [position] : [];
  });
}

/** 카카오 핀을 모두 찾아 봤는지. 찾는 중인 핀이 있으면 false다 */
export function placesSettled(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): boolean {
  return pins.every((pin) => pinLocated(pin, places) !== "loading");
}

/** 남은 카카오 핀이 이보다 적으면 금방 끝나니 다 찾고 한 번만 맞춘다 */
const FIRST_FIT_MIN_LOADING = 20;

/**
 * 카카오 핀을 다 찾기 전에 지도를 먼저 맞춰도 되는지(결정 0046).
 * 찾을 핀이 많이 남았고, 자리를 아는 핀이 절반을 넘었을 때다. 몇 개만 보고 맞추면 지도가 크게 두 번 움직인다.
 */
export function canFitEarly(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): boolean {
  const loading = pins.filter(
    (pin) => pinLocated(pin, places) === "loading",
  ).length;
  return (
    loading >= FIRST_FIT_MIN_LOADING &&
    drawablePositions(pins, places).length * 2 >= pins.length
  );
}
