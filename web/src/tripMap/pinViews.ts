// 여행 지도에 그릴 핀과 목록 줄을 만든다. React와 지도 없이 계산만 한다.
// 카카오 핀의 이름·위치는 화면 메모리에서 찾은 값(PlaceLookup)으로만 채운다(결정 0007).
import type { Place } from "../api/endpoints";
import type { Category, Pin } from "../collab/pins";
import type { LatLng } from "../geo/latLng";
import type { PinView } from "../map/pinView";
import type { RemoteDrag } from "../presence/awareness";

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

/** 위치를 못 찾았거나 아직 찾는 중인 핀의 상태 */
export type PinLocated = "ok" | "loading" | "missing" | "error";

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
    return pin.position ? "ok" : "missing";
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
  if (pin.name) {
    return pin.name;
  }
  if (pin.kind === "kakao") {
    return foundPlace(pin, places)?.name ?? pin.kakao.query;
  }
  return "이름 없는 장소";
}

function pinKind(category: Category): PinView["kind"] {
  return category === "lodging" ? "lodging" : "candidate";
}

export interface PinViewInput {
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  /** 남이 끄는 핀. 핀 id → 지금 위치 */
  drags: ReadonlyMap<string, RemoteDrag>;
  /** 남이 고른 핀. 핀 id → 고른 사람 색 */
  selections: ReadonlyMap<string, string>;
  /** 검색 결과. 아직 넣지 않은 장소를 점선 핀으로 그린다 */
  previews: readonly Place[];
  /** 편집 권한이면 직접 핀을 끌 수 있다 */
  canEdit: boolean;
}

/**
 * 지도에 그릴 핀. 위치를 모르는 핀은 뺀다(목록에 '위치를 찾지 못함'으로 남는다).
 * 남이 끄는 직접 핀은 문서 위치 대신 끄는 위치에 흐리게 그린다(결정 0016).
 * 이미 핀이 된 장소는 미리보기로 다시 그리지 않는다.
 */
export function buildPinViews({
  pins,
  places,
  drags,
  selections,
  previews,
  canEdit,
}: PinViewInput): PinView[] {
  const views: PinView[] = [];
  const pinnedPlaces = new Set<string>();
  for (const pin of pins) {
    if (pin.kind === "kakao") {
      pinnedPlaces.add(pin.kakao.placeId);
    }
    const drag = pin.kind === "dropped" ? drags.get(pin.id) : undefined;
    const position = drag?.position ?? pinPosition(pin, places);
    if (!position) {
      continue;
    }
    const selectedColor = selections.get(pin.id);
    views.push({
      id: pin.id,
      position,
      category: pin.category,
      label: pinLabel(pin, places),
      kind: pinKind(pin.category),
      ...(drag ? { ghost: true } : {}),
      ...(selectedColor ? { selectedColor } : {}),
      ...(canEdit && pin.kind === "dropped" ? { draggable: true } : {}),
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
  return views;
}

export interface PinRow {
  id: string;
  label: string;
  category: Category;
  located: PinLocated;
  /** 카카오 핀이면 장소 id. 다시 찾기에 쓴다 */
  placeId: string | null;
}

/** 후보 목록 줄. 문서 순서(만든 시각 순)를 그대로 둔다 */
export function buildPinRows(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): PinRow[] {
  return pins.map((pin) => ({
    id: pin.id,
    label: pinLabel(pin, places),
    category: pin.category,
    located: pinLocated(pin, places),
    placeId: pin.kind === "kakao" ? pin.kakao.placeId : null,
  }));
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
