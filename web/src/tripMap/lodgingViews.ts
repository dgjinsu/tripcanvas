// 숙소 비교표(F-13)의 줄을 만든다. React와 지도 없이 계산만 한다.
// 상태(확정·후보·탈락)는 collab/lodging.ts가 `lodging`에서 계산한 값을 받는다. 핀에 적힌 상태는 없다.
import type { LodgingState } from "../collab/lodging";
import type { Pin } from "../collab/pins";
import type { Voter } from "../collab/votes";
import { distanceMeters } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { CircleView } from "../map/mapCircles";
import type { CircleStyle } from "../map/mapView";
import { NO_COMMENTS, type CommentCount } from "./commentsSeen";
import {
  pinLabel,
  pinLocated,
  pinPosition,
  type PinLocated,
  type PlaceLookup,
} from "./pinViews";

export interface LodgingRow {
  id: string;
  label: string;
  located: PinLocated;
  /** 지금 위치. 가까운 역을 찾는 데 쓴다. 모르면 null이다 */
  position: LatLng | null;
  /** 카카오 핀이면 장소 id. 다시 찾기에 쓴다 */
  placeId: string | null;
  imageUrl: string | null;
  sourceUrl: string | null;
  /** 1박 가격(원). 적지 않았으면 null이다 */
  price: number | null;
  memo: string;
  createdBy: string | null;
  /** 투표한 참여자 id. 먼저 투표한 사람부터 */
  voters: string[];
  /** 댓글 수와 안 읽음(결정 0059) */
  comments: CommentCount;
  state: LodgingState;
  /** 동선 중심까지 직선 거리(m). 중심이나 위치를 모르면 null이다 */
  centerDistance: number | null;
  /** 반경 안(직선 거리)에 드는 확정 장소 수. 숙소 위치를 모르거나 확정한 장소가 없으면 null이다 */
  nearbyCount: number | null;
}

export type LodgingSort = "votes" | "price" | "distance";

export const LODGING_SORTS: readonly { key: LodgingSort; label: string }[] = [
  { key: "votes", label: "투표순" },
  { key: "price", label: "가격순" },
  { key: "distance", label: "동선 가까운 순" },
];

/**
 * 확정한 장소(숙소 빼고)의 위치. 위치를 모르는 장소는 뺀다. Day가 없는 확정 장소도 넣는다.
 * 동선 중심과 숙소 반경 안의 장소 수가 같이 쓴다.
 */
export function confirmedPlacePositions(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): LatLng[] {
  return pins.flatMap((pin) => {
    if (pin.category === "lodging" || pin.confirmed === undefined) {
      return [];
    }
    const position = pinPosition(pin, places);
    return position ? [position] : [];
  });
}

/**
 * 동선 중심. 확정한 장소(숙소 빼고)들의 위도와 경도를 각각 평균한다.
 * 확정한 장소가 없으면 null이다(결정 0027).
 */
export function routeCenter(
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): LatLng | null {
  const positions = confirmedPlacePositions(pins, places);
  if (positions.length === 0) {
    return null;
  }
  let lat = 0;
  let lng = 0;
  for (const position of positions) {
    lat += position.lat;
    lng += position.lng;
  }
  return { lat: lat / positions.length, lng: lng / positions.length };
}

/** 숙소 반경으로 고를 수 있는 걸음. 걷는 속도는 분에 80m로 어림한다(결정 0080) */
export const LODGING_RADII = [
  { minutes: 10, meters: 800 },
  { minutes: 15, meters: 1200 },
  { minutes: 20, meters: 1600 },
] as const;

export type RadiusMinutes = (typeof LODGING_RADII)[number]["minutes"];

/** 원을 모든 숙소에 옅게 그리나, 마우스를 올리거나 고른 숙소 하나에만 그리나 */
export type RadiusShow = "all" | "one";

export const RADIUS_SHOWS: readonly { key: RadiusShow; label: string }[] = [
  { key: "all", label: "모두" },
  { key: "one", label: "고른 숙소만" },
];

/** 숙소 반경 원. 화면 상태다. 문서와 접속 상태에 쓰지 않는다(결정 0080) */
export interface LodgingRadius {
  on: boolean;
  minutes: RadiusMinutes;
  show: RadiusShow;
}

export const DEFAULT_LODGING_RADIUS: LodgingRadius = {
  on: true,
  minutes: 15,
  show: "all",
};

/** 걸음(분)을 직선 반지름(m)으로 바꾼다 */
export function radiusMeters(minutes: RadiusMinutes): number {
  return LODGING_RADII.find((r) => r.minutes === minutes)?.meters ?? 1200;
}

/** 숙소 색(design-rules.md) */
const LODGING_INK = "#1A1D23";

/** 모두에 그릴 때의 옅은 원 */
export const FAINT_RADIUS_STYLE: CircleStyle = {
  strokeColor: LODGING_INK,
  strokeWidth: 1,
  strokeOpacity: 0.45,
  fillColor: LODGING_INK,
  fillOpacity: 0.05,
};

/** 마우스를 올리거나 고른 숙소의 원 */
export const FOCUS_RADIUS_STYLE: CircleStyle = {
  strokeColor: LODGING_INK,
  strokeWidth: 2,
  strokeOpacity: 0.85,
  fillColor: LODGING_INK,
  fillOpacity: 0.1,
};

/**
 * 지도에 그릴 숙소 반경 원. 위치를 모르는 숙소는 그리지 않는다.
 * `all`이면 탈락한 숙소를 빼고 모두 옅게, 고른 숙소는 진하게 그린다. `one`이면 고른 숙소 하나만 그린다.
 */
export function lodgingCircles(
  rows: readonly LodgingRow[],
  radius: LodgingRadius,
  focusId: string | null,
): CircleView[] {
  if (!radius.on) {
    return [];
  }
  const meters = radiusMeters(radius.minutes);
  return rows.flatMap((row) => {
    const focused = row.id === focusId;
    if (
      row.position === null ||
      (radius.show === "one" && !focused) ||
      (radius.show === "all" && !focused && row.state.status === "rejected")
    ) {
      return [];
    }
    return [
      {
        id: row.id,
        center: row.position,
        radius: meters,
        style: focused ? FOCUS_RADIUS_STYLE : FAINT_RADIUS_STYLE,
      },
    ];
  });
}

/** 숙소 핀의 줄. 문서 순서(만든 시각 순)다 */
export function buildLodgingRows({
  pins,
  places,
  votes,
  states,
  center,
  comments,
  radius = radiusMeters(DEFAULT_LODGING_RADIUS.minutes),
}: {
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  votes: ReadonlyMap<string, readonly Voter[]>;
  states: ReadonlyMap<string, LodgingState>;
  center: LatLng | null;
  comments?: ReadonlyMap<string, CommentCount>;
  /** 반경 안 장소 수를 셀 반지름(m) */
  radius?: number;
}): LodgingRow[] {
  const confirmed = confirmedPlacePositions(pins, places);
  return pins.flatMap((pin) => {
    if (pin.category !== "lodging") {
      return [];
    }
    const position = pinPosition(pin, places);
    return [
      {
        id: pin.id,
        label: pinLabel(pin, places),
        located: pinLocated(pin, places),
        position,
        placeId: pin.kind === "kakao" ? pin.kakao.placeId : null,
        imageUrl: pin.imageUrl ?? null,
        sourceUrl: pin.sourceUrl ?? null,
        price: pin.pricePerNight ?? null,
        memo: pin.memo ?? "",
        createdBy: pin.createdBy,
        voters: (votes.get(pin.id) ?? []).map((v) => v.participantId),
        comments: comments?.get(pin.id) ?? NO_COMMENTS,
        state: states.get(pin.id) ?? { status: "candidate" },
        centerDistance:
          center && position ? distanceMeters(center, position) : null,
        nearbyCount:
          position && confirmed.length > 0
            ? confirmed.filter((p) => distanceMeters(position, p) <= radius)
                .length
            : null,
      },
    ];
  });
}

/** 값이 없는 줄은 맨 뒤다. 같으면 원래 순서를 지킨다 */
function compareMissingLast(a: number | null, b: number | null): number {
  if (a === null || b === null) {
    return a === b ? 0 : a === null ? 1 : -1;
  }
  return a - b;
}

/**
 * 고른 기준으로 줄을 늘어놓는다. 기준 값이 같으면 원래 순서(만든 시각 순)다.
 * 투표순은 표가 많은 것부터, 가격순은 싼 것부터, 동선 가까운 순은 동선 중심에 가까운 것부터다.
 * 가격이나 거리를 모르는 줄은 맨 뒤에 둔다.
 */
export function sortLodgingRows(
  rows: readonly LodgingRow[],
  sort: LodgingSort,
): LodgingRow[] {
  const sorted = [...rows];
  if (sort === "votes") {
    return sorted.sort((a, b) => b.voters.length - a.voters.length);
  }
  if (sort === "price") {
    return sorted.sort((a, b) => compareMissingLast(a.price, b.price));
  }
  return sorted.sort((a, b) =>
    compareMissingLast(a.centerDistance, b.centerDistance),
  );
}

/**
 * 확정 안내 카드에 띄울 것. 아직 정하지 않은 숙소 후보 중 득표 1위가 하나면 `leader`, 둘 이상이면 `tie`다.
 * 표가 없거나 후보가 없으면 null이다. 자동으로 확정하지 않는다(docs/realtime.md 원칙 7).
 */
export function lodgingPick(
  rows: readonly LodgingRow[],
):
  | { kind: "leader"; row: LodgingRow }
  | { kind: "tie"; rows: LodgingRow[] }
  | null {
  const open = rows.filter((row) => row.state.status === "candidate");
  const top = Math.max(0, ...open.map((row) => row.voters.length));
  if (top === 0) {
    return null;
  }
  const best = open.filter((row) => row.voters.length === top);
  return best.length === 1
    ? { kind: "leader", row: best[0]! }
    : { kind: "tie", rows: best };
}
