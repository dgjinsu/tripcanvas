// 내 지도가 왜 움직였는지 기억하고, 누가 따라올 때 그 이유로 만든 값을 보낸다(결정 0048).
// 앱이 지도를 옮길 때는 지도를 바로 부르지 않고 여기를 거친다.
import { centerFor, setViewFor } from "../map/centerFor";
import type { FitPadding, LatLng, MapView } from "../map/mapView";
import type { PresenceView } from "./awareness";
import {
  isPublicCenter,
  originAfterRelay,
  samePresenceView,
  viewToSend,
  type ViewOrigin,
} from "./followView";
import { throttle } from "./throttle";

/** 보는 지도는 기기마다 초당 최대 10번 보낸다 */
export const VIEW_HZ = 10;

/**
 * 이만큼 끌어야 사람이 가운데를 정한 것으로 본다(px).
 * 끌기 시작할 때의 가운데는 아직 핀이나 검색 결과의 카카오 좌표다. 그 값이 나가지 않게 한다.
 */
export const MIN_DRAG_PX = 24;

export interface ViewTracker {
  /** 점들이 모두 보이게 맞춘다 */
  fit(positions: readonly LatLng[], padding?: number | FitPadding): void;
  /** 핀의 일부(한 Day)가 보이게 맞춘다. 남에게는 알리지 않는다. 나를 따라오는 지도는 그대로 있는다 */
  fitPart(positions: readonly LatLng[], padding?: number | FitPadding): void;
  /**
   * 핀으로 옮긴다. level이 없으면 확대는 그대로 두고 부드럽게 옮긴다.
   * padding이 있으면 그만큼 비우고 남은 자리의 가운데에 핀을 둔다. 보내는 값은 같다
   */
  toPin(
    pinId: string,
    position: LatLng,
    level?: number,
    padding?: FitPadding,
  ): void;
  /** 핀이 아닌 카카오 장소로 옮긴다. 이 자리는 보내지 않는다 */
  toPlace(position: LatLng, level: number, padding?: FitPadding): void;
  /** 사람이 정한 자리(남의 커서)로 옮긴다 */
  toPoint(position: LatLng): void;
  /**
   * 남을 따라가며 옮긴다. move가 지도를 옮긴다. 아직 옮길 수 없으면 null을 준다.
   * open이면 옮기기 전과 뒤의 가운데를 남이 알아도 된다. 아니면 중간 자리를 거치지 않고 바로 옮겨야 한다.
   * kakao는 옮겨 가는 카카오 자리다. 지도 가운데가 그 자리와 다를 수 있어 따로 받는다.
   */
  relay(
    view: PresenceView,
    move: ((open: boolean) => void) | null,
    kakao?: LatLng,
  ): void;
  /** 따라가기를 멈췄다 */
  endRelay(): void;
  /** 나를 따라오는 사람이 있으면 켠다. 끄면 보낸 값을 비운다 */
  setActive(active: boolean): void;
  /** 그만 듣는다. 보낸 값이 있으면 비운다 */
  stop(): void;
}

export function createViewTracker(options: {
  map: MapView;
  send: (view: PresenceView | null) => void;
  /**
   * 앱이 카카오에서 받은 자리로 지도를 옮기거나 그 자리에서 옮겨 가기 바로 전에 부른다.
   * 멈춘 포인터의 커서가 옮기기 전과 뒤에 모두 나가면 그 차이로 카카오 좌표를 계산할 수 있다.
   */
  onAppMove?: () => void;
}): ViewTracker {
  const { map, send, onAppMove } = options;
  let origin: ViewOrigin = { kind: "held", last: null };
  /** 끌기 시작할 때의 가운데. 끄는 동안만 있다 */
  let dragFrom: LatLng | null = null;
  /**
   * 카카오에서 받은 자리들. 끌어서 여기로 돌아와도 가운데를 보내지 않는다.
   * shifted는 지도 상자 크기가 바뀐 만큼 place를 옮긴 자리다
   */
  let hidden: { place: LatLng; shifted: LatLng }[] = [];
  /** 끌기 전의 이유. 가운데를 보낼 수 없을 때 쓴다 */
  let beforeDrag: ViewOrigin = origin;
  let active = false;
  let sent: PresenceView | null = null;

  const farFrom = (from: LatLng) => {
    const a = map.toPoint(from);
    const b = map.toPoint(map.getView().center);
    return Math.hypot(a.x - b.x, a.y - b.y) >= MIN_DRAG_PX;
  };
  const hide = (place: LatLng) => {
    hidden.push({ place, shifted: place });
  };
  /** 끌어서 카카오 자리로 돌아와 있는가 */
  const isBack = () =>
    origin.kind === "dragged" &&
    hidden.some(({ place, shifted }) => !farFrom(place) || !farFrom(shifted));

  /**
   * 지도 상자의 절반 크기. 지도에게 물어 읽는다. 상자 요소의 크기는 지도가 새 크기를 알기 전에 먼저 바뀐다.
   */
  const readHalf = () => map.toPoint(map.getView().center);
  let half = readHalf();
  let level = map.getView().level;
  let wasBack = false;

  /**
   * 지도 상자 크기가 바뀌면(화면 키보드, 창 크기) 지도는 왼쪽 위를 지키고 가운데를 절반만큼 옮긴다.
   * 사람이 끈 것이 아니다. 견주는 자리도 같은 만큼 옮겨, 끈 거리로 세지 않는다.
   */
  const followResize = () => {
    const next = readHalf();
    const x = next.x - half.x;
    const y = next.y - half.y;
    // 1px은 반올림 오차다.
    if (Math.hypot(x, y) <= 1) {
      return;
    }
    half = next;
    const shift = (position: LatLng) => {
      const point = map.toPoint(position);
      return map.toLatLng({ x: point.x + x, y: point.y + y });
    };
    if (dragFrom) {
      dragFrom = shift(dragFrom);
    }
    hidden = hidden.map(({ place, shifted }) => ({
      place,
      shifted: shift(shifted),
    }));
  };

  /** 카카오 자리에서 확대하면 가운데가 그 자리에서 나온 값으로 바뀐다. 새 가운데도 숨긴다 */
  const followZoom = () => {
    const view = map.getView();
    if (view.level !== level) {
      level = view.level;
      if (wasBack) {
        hide(view.center);
      }
    }
  };

  /** 지금 자리의 이유. 끌어서 카카오 자리로 돌아왔으면 끌기 전의 이유다 */
  const effective = () => (isBack() ? beforeDrag : origin);
  const current = () => viewToSend(effective(), map.getView());

  const flush = () => {
    const next = active ? current() : null;
    if (!samePresenceView(next, sent)) {
      sent = next;
      send(next);
    }
  };
  const schedule = throttle(1000 / VIEW_HZ, flush);

  const offUser = map.onUserMove((kind) => {
    // 끌기가 끝나거나 확대하면 지운다. 확대로 움직인 거리를 끈 거리로 세면 안 된다.
    dragFrom = null;
    if (kind === "dragstart" && origin.kind !== "dragged") {
      dragFrom = map.getView().center;
      if (!isPublicCenter(origin)) {
        hide(dragFrom);
      }
    }
  });
  const offView = map.onViewChange(() => {
    followResize();
    followZoom();
    if (dragFrom && farFrom(dragFrom)) {
      dragFrom = null;
      beforeDrag = origin;
      origin = { kind: "dragged" };
    }
    wasBack = isBack();
    if (active) {
      schedule();
    }
  });

  const moveWith = (
    next: ViewOrigin,
    move: ((open: boolean) => void) | null,
    kakao?: LatLng,
  ) => {
    // 이유를 먼저 바꾼다. 옮기는 동안의 가운데가 옛 이유로 나가면 안 된다.
    const open = isPublicCenter(effective()) && isPublicCenter(next);
    origin = next;
    dragFrom = null;
    wasBack = false;
    hidden = [];
    if (kakao) {
      hide(kakao);
    }
    if (move) {
      if (!open) {
        onAppMove?.();
      }
      move(open);
    }
    if (active) {
      schedule();
    }
  };

  return {
    fit: (positions, padding) =>
      moveWith({ kind: "fit" }, () => map.fitBounds(positions, padding)),
    // 맞춘 가운데는 카카오 좌표에서 나온 값이라 보내지 않는다.
    fitPart: (positions, padding) =>
      moveWith({ kind: "held", last: current() }, () =>
        map.fitBounds(positions, padding),
      ),
    // 비켜 둔 지도 가운데도 카카오 좌표에서 나온 값이다. 끌어서 그리로 돌아와도 보내지 않는다.
    toPin: (pinId, position, level, padding) =>
      moveWith(
        { kind: "pin", pinId },
        () => {
          if (level === undefined) {
            const center = centerFor(map, position, padding);
            hide(center);
            map.panTo(center);
          } else {
            hide(setViewFor(map, position, level, padding));
          }
        },
        position,
      ),
    toPlace: (position, level, padding) =>
      moveWith(
        { kind: "held", last: current() },
        () => {
          hide(setViewFor(map, position, level, padding));
        },
        position,
      ),
    toPoint: (position) =>
      moveWith({ kind: "point", position }, () => map.panTo(position)),
    relay: (view, move, kakao) =>
      moveWith({ kind: "relay", view }, move, kakao),
    endRelay() {
      if (origin.kind === "relay") {
        origin = originAfterRelay(origin.view);
      }
    },
    setActive(next) {
      if (active !== next) {
        active = next;
        schedule.cancel();
        flush();
      }
    },
    stop() {
      offUser();
      offView();
      active = false;
      schedule.cancel();
      flush();
    },
  };
}
