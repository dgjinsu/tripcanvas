// 휴대폰 화면(F-10)의 상태와 계산. 배치는 tripMap.css의 미디어 쿼리가 하고, 여기서는 고르기만 한다(결정 0035).

import { formatKm } from "../geo/distance";
import type { FitPadding, Point } from "../map/mapView";
import { EDGE_INSETS, type EdgeInsets } from "../presence/edge";

/** 이보다 좁으면 휴대폰 배치다. tripMap.css와 index.css의 미디어 쿼리와 같은 값이다 */
export const MOBILE_QUERY = "(max-width: 767px)";

/** 아래 시트의 크기. 접으면 Day 탭과 그날 요약, 펼치면 동선 전체가 보인다 */
export type SheetSize = "collapsed" | "expanded";

/** 접은 시트 높이(px). design-rules.md의 '휴대폰 배치' */
export const SHEET_COLLAPSED = 212;
/** 펼친 시트 높이(px). 화면이 낮으면 덜 편다(sheetHeights) */
export const SHEET_EXPANDED = 560;
/** 지도 위 머리줄(위 여백 12 + 높이 44 + 아래 여백 16)이 차지하는 높이 */
export const SHEET_TOP_GAP = 72;
/** 이보다 적게 움직이면 끌기가 아니라 누르기다 */
export const SHEET_TAP_PX = 8;
/** 이보다 빠르게 놓으면(px/ms) 움직인 쪽으로 넘긴다 */
export const SHEET_FLICK = 0.5;

/** 시트 바로 위에 뜬 툴바와 `+`가 차지하는 높이(아래 여백 16 + `+` 56) */
const ABOVE_SHEET = 72;
/** 상태 띠와 그 아래에 두는 것 사이 */
const BELOW_STATUS = 8;

/** 위에서 가려지는 높이. 머리줄과 그 아래 상태 띠다. statusBottom은 띠의 아래 끝이고 없으면 0이다 */
function coveredTop(statusBottom: number): number {
  return Math.max(
    SHEET_TOP_GAP,
    statusBottom > 0 ? statusBottom + BELOW_STATUS : 0,
  );
}

/**
 * 화면 높이에 맞춘 시트 높이. 펼친 높이는 접은 높이보다 작지 않다.
 * 낮은 화면에서는 시트 위의 툴바와 `+`가 머리줄과 상태 띠를 덮지 않을 만큼만 편다.
 * tripMap.css의 펼친 --sheet-h와 같은 식이다
 */
export function sheetHeights(
  viewportHeight: number,
  statusBottom = 0,
): {
  collapsed: number;
  expanded: number;
} {
  const expanded = Math.min(
    SHEET_EXPANDED,
    Math.max(
      SHEET_COLLAPSED,
      viewportHeight - coveredTop(statusBottom) - ABOVE_SHEET,
    ),
  );
  return { collapsed: SHEET_COLLAPSED, expanded };
}

/** 손잡이를 끄는 동안의 높이. 시작 높이에서 끈 만큼(아래가 +) 바꾸고 접은·펼친 높이 사이로 묶는다 */
export function dragSheetHeight(
  startHeight: number,
  dy: number,
  heights: { collapsed: number; expanded: number },
): number {
  return Math.min(
    heights.expanded,
    Math.max(heights.collapsed, startHeight - dy),
  );
}

/** 핀은 기준점 위로 솟는다. 머리줄 아래에 핀 하나 높이를 더 비운다 */
const FIT_TOP = SHEET_TOP_GAP + 40;
const FIT_SIDE = 48;
/** 시트 위에 비울 높이 */
const FIT_ABOVE_SHEET = 24;
/** 낮은 화면에서도 핀을 흩어 놓을 높이. 이보다 줄이면 지도가 너무 멀어진다 */
const FIT_MIN_ROOM = 64;

/** 처음 지도를 맞출 때 비울 가장자리. 핀이 시트 뒤에 숨지 않게 한다 */
export function sheetFitPadding(
  sheet: SheetSize,
  viewportHeight: number,
): FitPadding {
  return {
    top: FIT_TOP,
    right: FIT_SIDE,
    bottom: Math.max(
      0,
      Math.min(
        sheetHeights(viewportHeight)[sheet] + FIT_ABOVE_SHEET,
        viewportHeight - FIT_TOP - FIT_MIN_ROOM,
      ),
    ),
    left: FIT_SIDE,
  };
}

/** 자리를 찍거나 붙여넣기의 자리를 보는 동안 남는 단추가 차지하는 높이(아래 여백 24 + 높이 44) */
const PLACING_BAR = 68;
/** 핀 카드와 참여자 카드의 가장 큰 높이. tripMap.css의 60dvh와 같다 */
const CARD_MAX_RATIO = 0.6;

/**
 * 화면 밖 커서의 이름표를 둘 높이.
 * 가장자리 여백 18 + 화살표에서 이름표까지 14 + 이름표 24다. 위쪽과 아래쪽이 같다
 */
const EDGE_ROOM = EDGE_INSETS.top + 14 + 24;
/** 핀 하나가 보이는 높이 */
const PIN_ROOM = 32;

/** 아래에서 가려지는 높이. 시트 위에 뜬 툴바와 `+`도 센다 */
function coveredBottom(
  layer: MobileLayer,
  sheet: SheetSize,
  viewportHeight: number,
  statusBottom: number,
): number {
  if (layer === "card") {
    return viewportHeight * CARD_MAX_RATIO;
  }
  return layer === "placing" || layer === "peek"
    ? PLACING_BAR
    : sheetHeights(viewportHeight, statusBottom)[sheet] + ABOVE_SHEET;
}

/**
 * 화면 밖 커서를 붙일 가장자리. 머리줄과 상태 띠, 아래에 뜬 것을 피한다.
 * 이름표는 누를 수 있어서 그 위에 놓이면 아래 단추를 누르지 못한다.
 * 이름표를 둘 높이가 남지 않으면 null이다. 낮은 화면에서 시트를 펼쳤을 때가 그렇다.
 */
export function mobileEdgeInsets(
  layer: MobileLayer,
  sheet: SheetSize,
  viewportHeight: number,
  statusBottom = 0,
): EdgeInsets | null {
  const top = coveredTop(statusBottom);
  const bottom = coveredBottom(layer, sheet, viewportHeight, statusBottom);
  if (viewportHeight - top - bottom < EDGE_ROOM) {
    return null;
  }
  return {
    top: top + EDGE_INSETS.top,
    right: EDGE_INSETS.right,
    bottom: bottom + EDGE_INSETS.top,
    left: EDGE_INSETS.left,
  };
}

/**
 * 핀이나 장소로 지도를 옮길 때 비울 자리. 남은 자리의 가운데에 핀을 둔다.
 * 툴바까지 비우면 핀 하나 둘 높이도 없을 때는 툴바를 세지 않는다.
 */
export function mobilePinPadding(
  layer: MobileLayer,
  sheet: SheetSize,
  viewportHeight: number,
  statusBottom = 0,
): FitPadding {
  const top = coveredTop(statusBottom);
  const bottom = coveredBottom(layer, sheet, viewportHeight, statusBottom);
  const toolbar =
    layer !== "card" &&
    layer !== "placing" &&
    layer !== "peek" &&
    viewportHeight - top - bottom < PIN_ROOM
      ? ABOVE_SHEET
      : 0;
  return {
    top,
    right: 0,
    bottom: Math.max(0, Math.min(bottom - toolbar, viewportHeight - top)),
    left: 0,
  };
}

/** 이 점의 핀이 가려지지 않았는지. 핀을 눌렀을 때 지도를 옮길지 정한다 */
export function isPinClear(
  point: Point,
  size: { width: number; height: number },
  padding: FitPadding,
): boolean {
  return (
    point.x >= PIN_ROOM &&
    point.x <= size.width - PIN_ROOM &&
    point.y >= padding.top + PIN_ROOM / 2 &&
    point.y <= size.height - padding.bottom - PIN_ROOM
  );
}

/**
 * 손을 뗀 뒤의 시트 크기. 거의 움직이지 않았으면 누르기로 보고 바꾼다.
 * 빠르게 튕겼으면 그 방향으로, 아니면 놓은 높이가 가까운 쪽으로 간다.
 */
export function snapSheet(
  from: SheetSize,
  dy: number,
  velocity: number,
  heights: { collapsed: number; expanded: number },
): SheetSize {
  if (Math.abs(dy) < SHEET_TAP_PX) {
    return from === "collapsed" ? "expanded" : "collapsed";
  }
  if (velocity > SHEET_FLICK) {
    return "collapsed";
  }
  if (velocity < -SHEET_FLICK) {
    return "expanded";
  }
  const start = heights[from];
  const height = dragSheetHeight(start, dy, heights);
  const middle = (heights.collapsed + heights.expanded) / 2;
  return height > middle ? "expanded" : "collapsed";
}

/**
 * 휴대폰에서 지도 위에 무엇이 떠 있는지.
 * - `sheet`: 지도와 아래 시트
 * - `card`: 지도와 아래 핀 카드·참여자 카드. 시트는 숨긴다
 * - `screen`: 검색, 붙여넣기, 숙소 비교, 준비물, 가계부, 핀 페이지, 여행 설정을 화면 가득 연다
 * - `placing`: 붙여 넣은 장소의 자리를 찍는 동안. 지도만 보인다
 * - `peek`: 붙여넣기의 `지도`로 그 자리를 보는 동안. 지도와 `붙여넣기로 돌아가기`만 보인다
 */
export type MobileLayer = "sheet" | "card" | "screen" | "placing" | "peek";

export type PanelType =
  | "pin"
  | "page"
  | "people"
  | "paste"
  | "lodging"
  | "packing"
  | "ledger"
  | "decisions"
  | "news"
  | "deleted"
  | "settings"
  | "export"
  | "recap";

export function mobileLayer({
  panel,
  searchOpen,
  pastePlacing,
  pastePeek = false,
}: {
  panel: PanelType | null;
  searchOpen: boolean;
  pastePlacing: boolean;
  /** 붙여넣기 줄의 `지도`를 눌러 패널을 가리고 지도를 보는 중이다 */
  pastePeek?: boolean;
}): MobileLayer {
  if (panel === "paste" && pastePlacing) {
    return "placing";
  }
  if (panel === "paste" && pastePeek) {
    return "peek";
  }
  if (panel === "pin" || panel === "people") {
    return "card";
  }
  if (panel !== null || searchOpen) {
    return "screen";
  }
  return "sheet";
}

/** 시트 맨 위의 그날 요약. `Day 2 · 5월 4일(토) · 3곳 · 직선 16.3km` */
export function daySummary({
  day,
  date,
  places,
  meters,
}: {
  day: number;
  /** `5월 3일(금)` */
  date: string;
  /** 그날 동선의 장소 수. 숙소는 세지 않는다 */
  places: number;
  /** 구간 직선 거리의 합. 잴 구간이 없으면 null이다 */
  meters: number | null;
}): string {
  if (places === 0) {
    return `Day ${day} · ${date}`;
  }
  return [
    `Day ${day}`,
    date,
    `${places}곳`,
    meters !== null && `직선 ${formatKm(meters)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * 툴바 안내 글. 되돌리기 안내가 먼저고, 자리를 찍는 중이면 찍는 방법을 알린다.
 * 휴대폰은 지도를 가리지 않게 평소 안내를 쓰지 않는다(null).
 */
export function toolbarHint({
  undoNote,
  pastePlacing,
  mobile,
  board = false,
  settled = false,
  noMap = false,
}: {
  undoNote: string | null;
  pastePlacing: boolean;
  mobile: boolean;
  /** 보드 보기. 지도가 없으니 카드 끄는 방법을 알린다 */
  board?: boolean;
  /** 장소를 몇 개 넣어 본 여행. 지도에 찍는 방법을 더 알리지 않는다 */
  settled?: boolean;
  /** 인터넷이 없어 지도를 띄우지 못했다(결정 0077). 지도에 찍는 방법을 알리지 않는다 */
  noMap?: boolean;
}): string | null {
  if (undoNote !== null) {
    return undoNote;
  }
  if (pastePlacing) {
    return mobile
      ? "붙여 넣은 장소의 자리를 지도에서 길게 눌러 찍어 주세요."
      : "붙여 넣은 장소의 자리를 지도에서 우클릭하거나 길게 눌러 찍어 주세요.";
  }
  if (board) {
    return "카드를 끌어 Day와 순서를 정해요.";
  }
  if (noMap) {
    return null;
  }
  return mobile || settled
    ? null
    : "지도를 우클릭하거나 길게 누르면 그 자리에 장소를 넣어요.";
}
