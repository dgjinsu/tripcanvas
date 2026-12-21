// 남의 커서를 지도 위 별도 층에 그린다(결정 0011). 카카오 오버레이를 쓰지 않는다.
// 매 프레임 지도 어댑터의 toPoint로 화면 자리를 다시 계산한다. 지도가 움직여도 커서는 같은 장소에 있다.
import { sameLatLng, type LatLng, type MapView } from "../map/mapView";
import type { RemoteCursor } from "./awareness";
import { chatSide } from "./chatPlace";
import {
  EDGE_INSETS,
  edgeLabelOffset,
  followStep,
  placeCursor,
  type EdgeInsets,
  type Size,
} from "./edge";

export interface CursorRenderer {
  /** 그릴 커서를 바꾼다. 빠진 기기의 커서는 지운다 */
  setCursors(cursors: readonly RemoteCursor[]): void;
  stop(): void;
}

interface Drawn {
  cursor: RemoteCursor;
  shown: LatLng;
  element: HTMLButtonElement;
  tag: HTMLSpanElement;
  edge: boolean | null;
  /** 글이 든 이름표의 크기. 글이 바뀌면 다시 잰다 */
  chatBox: Size | null;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function createCursorElement(): {
  element: HTMLButtonElement;
  tag: HTMLSpanElement;
} {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "remote-cursor";

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "remote-cursor-arrow");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "20");
  svg.setAttribute("viewBox", "0 0 18 20");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  // 화살표 끝은 (1, 1), 왼쪽 위다.
  path.setAttribute("d", "M1 1l15 7-6.5 2L7 17z");
  path.setAttribute("fill", "var(--cursor-color)");
  path.setAttribute("stroke", "#fff");
  path.setAttribute("stroke-width", "1.5");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);

  const tag = document.createElement("span");
  tag.className = "remote-cursor-tag";
  element.append(svg, tag);
  return { element, tag };
}

/** 이름표에 이름과 글을 넣는다. 남이 보낸 글이라 글로만 넣는다 */
function fillTag(element: HTMLElement, tag: HTMLElement, cursor: RemoteCursor) {
  tag.textContent = cursor.nickname;
  element.classList.toggle("remote-cursor--chat", cursor.chat !== null);
  if (cursor.chat !== null) {
    const chat = document.createElement("span");
    chat.className = "remote-cursor-chat";
    chat.textContent = cursor.chat;
    tag.append(chat);
  }
}

export function createCursorRenderer(options: {
  map: MapView;
  /** 지도 상자와 같은 자리, 같은 크기의 층 */
  layer: HTMLElement;
  /**
   * 지도 크기로 가장자리 여백을 정한다. 지도 위에 뜬 것을 화면 밖 커서가 가리지 않게 한다.
   * 이름표를 둘 자리가 없으면 null이다. 그동안 화면 밖 커서를 감춘다
   */
  insets?: (size: Size) => EdgeInsets | null;
  /** 화면 밖 커서를 눌렀을 때. 기본은 지도를 바로 옮긴다 */
  onGoTo?: (position: LatLng) => void;
  requestFrame?: (callback: (time: number) => void) => number;
  cancelFrame?: (handle: number) => void;
}): CursorRenderer {
  const { map, layer } = options;
  const insets = options.insets ?? (() => EDGE_INSETS);
  const goTo = options.onGoTo ?? ((position) => map.panTo(position));
  const requestFrame =
    options.requestFrame ?? ((cb) => window.requestAnimationFrame(cb));
  const cancelFrame =
    options.cancelFrame ?? ((handle) => window.cancelAnimationFrame(handle));
  const drawn = new Map<number, Drawn>();
  let frame: number | null = null;
  let lastTime: number | null = null;

  const remove = (clientId: number) => {
    drawn.get(clientId)?.element.remove();
    drawn.delete(clientId);
  };

  const place = (item: Drawn, size: Size) => {
    const room = insets(size);
    const placement = placeCursor(
      map.toPoint(item.shown),
      size,
      room ?? EDGE_INSETS,
    );
    const { element } = item;
    // visibility로 감추면 키보드와 낭독기도 건너뛴다.
    element.style.visibility = !placement.inside && !room ? "hidden" : "";
    element.style.transform = `translate(${placement.x}px, ${placement.y}px)`;
    const edge = !placement.inside;
    if (item.edge !== edge) {
      item.edge = edge;
      item.chatBox = null;
      element.classList.toggle("remote-cursor--edge", edge);
      // 화면 안 커서는 지도 조작을 막지 않는다. 가장자리 커서만 누를 수 있다.
      element.tabIndex = edge ? 0 : -1;
      element.setAttribute("aria-hidden", edge ? "false" : "true");
    }
    if (placement.inside && item.cursor.chat !== null) {
      item.chatBox ??= {
        width: item.tag.offsetWidth,
        height: item.tag.offsetHeight,
      };
      const side = chatSide(placement, size, item.chatBox);
      element.classList.toggle("remote-cursor--left", side.left);
      element.classList.toggle("remote-cursor--up", side.up);
    }
    if (!placement.inside) {
      const label = edgeLabelOffset(placement.angle);
      element.style.setProperty("--angle", `${placement.angle}rad`);
      element.style.setProperty("--tag-x", `${label.x}px`);
      element.style.setProperty("--tag-y", `${label.y}px`);
      element.style.setProperty("--tag-align-x", `${label.alignX * 100}%`);
      element.style.setProperty("--tag-align-y", `${label.alignY * 100}%`);
    }
  };

  const tick = (time: number) => {
    frame = null;
    const dt = lastTime === null ? 16 : time - lastTime;
    lastTime = time;
    // 지도 상자와 이 층은 크기가 같다. 프레임마다 한 번만 읽는다.
    const size = {
      width: map.container.clientWidth,
      height: map.container.clientHeight,
    };
    for (const item of drawn.values()) {
      if (!sameLatLng(item.shown, item.cursor.position)) {
        item.shown = followStep(item.shown, item.cursor.position, dt);
      }
      place(item, size);
    }
    schedule();
  };

  // 커서가 있는 동안만 프레임을 돈다. 지도가 움직일 수 있어 멈춘 커서도 매 프레임 다시 놓는다.
  const schedule = () => {
    if (frame === null && drawn.size > 0) {
      frame = requestFrame(tick);
    }
    if (drawn.size === 0) {
      lastTime = null;
    }
  };

  return {
    setCursors(cursors) {
      const keep = new Set(cursors.map((cursor) => cursor.clientId));
      for (const clientId of [...drawn.keys()]) {
        if (!keep.has(clientId)) {
          remove(clientId);
        }
      }
      for (const cursor of cursors) {
        const existing = drawn.get(cursor.clientId);
        if (existing) {
          if (
            existing.cursor.nickname !== cursor.nickname ||
            existing.cursor.chat !== cursor.chat
          ) {
            fillTag(existing.element, existing.tag, cursor);
            existing.chatBox = null;
          }
          if (existing.cursor.color !== cursor.color) {
            existing.element.style.setProperty("--cursor-color", cursor.color);
          }
          existing.cursor = cursor;
          existing.element.setAttribute(
            "aria-label",
            `${cursor.nickname} 커서로 지도 옮기기`,
          );
          continue;
        }
        const { element, tag } = createCursorElement();
        fillTag(element, tag, cursor);
        element.style.setProperty("--cursor-color", cursor.color);
        element.setAttribute(
          "aria-label",
          `${cursor.nickname} 커서로 지도 옮기기`,
        );
        element.dataset.clientId = String(cursor.clientId);
        const item: Drawn = {
          cursor,
          shown: cursor.position,
          element,
          tag,
          edge: null,
          chatBox: null,
        };
        element.addEventListener("click", () => {
          if (item.edge) {
            goTo(item.cursor.position);
          }
        });
        layer.appendChild(element);
        drawn.set(cursor.clientId, item);
        // 처음 그릴 때는 다음 프레임을 기다리지 않고 바로 놓는다.
        place(item, {
          width: map.container.clientWidth,
          height: map.container.clientHeight,
        });
      }
      schedule();
    },

    stop() {
      if (frame !== null) {
        cancelFrame(frame);
        frame = null;
      }
      for (const clientId of [...drawn.keys()]) {
        remove(clientId);
      }
    },
  };
}
