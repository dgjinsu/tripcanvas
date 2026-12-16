// 지도에 그릴 핀의 뷰 모델과 그 모양. 모양은 design-rules.md의 '핀'을 따른다.
import { sameLatLng, type LatLng } from "./mapView";
import { createCategoryIcon, type PinCategory } from "./pinIcons";

/**
 * candidate: 후보. 흰 동그라미, 회색 테두리, 카테고리 아이콘.
 * stop: 확정해 동선에 들어간 핀. Day 색으로 채운 동그라미에 순서 번호.
 * confirmed: Day가 없는 확정 핀. `#3B424D`로 채운 동그라미에 흰 체크(결정 0021).
 * lodging: 숙소 후보. 흰 알약에 검은 테두리. 탈락이면 `rejected`로 흐리게 하고 이름에 줄을 긋는다.
 * stay: 확정한 숙소. 검은 알약에 집 아이콘과 이름.
 * preview: 검색 미리보기(아직 넣지 않음). 파란 점선 동그라미.
 * center: 동선 중심 점(F-13). 문서의 핀이 아니고 누를 수 없다.
 */
export type PinKind =
  | "candidate"
  | "stop"
  | "confirmed"
  | "lodging"
  | "stay"
  | "preview"
  | "center";

export interface PinView {
  id: string;
  position: LatLng;
  category: PinCategory;
  /** 이름표 글. 표 수를 붙이려면 만드는 쪽이 붙인다(예: "국제시장 · 2표") */
  label: string;
  kind: PinKind;
  /** 남이 끄는 중이라 흐리게 그린다 */
  ghost?: boolean;
  /** 고르지 않은 Day의 동선 핀이라 흐리게 그린다(design-rules.md의 '핀') */
  dimmed?: boolean;
  /** 탈락한 숙소 후보(F-13). 흐리게 하고 이름에 줄을 긋는다 */
  rejected?: boolean;
  /** 고른 사람의 색. 이 색으로 테두리를 두른다 */
  selectedColor?: string;
  /** 누른 채 끌어 옮길 수 있다. 직접 핀이고 편집 권한일 때만 켠다 */
  draggable?: boolean;
  /** stop일 때 Day 색과 그 Day 안의 순서 번호(1부터) */
  dayColor?: string;
  number?: number;
}

export function samePinView(a: PinView, b: PinView): boolean {
  return (
    a.id === b.id &&
    sameLatLng(a.position, b.position) &&
    a.category === b.category &&
    a.label === b.label &&
    a.kind === b.kind &&
    (a.ghost ?? false) === (b.ghost ?? false) &&
    (a.dimmed ?? false) === (b.dimmed ?? false) &&
    (a.rejected ?? false) === (b.rejected ?? false) &&
    (a.selectedColor ?? "") === (b.selectedColor ?? "") &&
    (a.draggable ?? false) === (b.draggable ?? false) &&
    (a.dayColor ?? "") === (b.dayColor ?? "") &&
    (a.number ?? 0) === (b.number ?? 0)
  );
}

/** 위치 말고 모양에 쓰는 값이 같은지 본다 */
export function samePinLook(a: PinView, b: PinView): boolean {
  return samePinView({ ...a, position: b.position }, b);
}

function span(className: string): HTMLSpanElement {
  const element = document.createElement("span");
  element.className = className;
  return element;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Day가 없는 확정 핀의 흰 체크 */
function createCheckIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M5 12.5l4.5 4.5L19 7.5");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "2.6");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

/**
 * 핀 요소의 안과 클래스를 뷰 모델대로 다시 채운다. 요소 자체는 그대로 둔다.
 * 끄는 중에 모양이 바뀌어도 포인터 잡기가 풀리지 않게 하려고다.
 */
export function renderPin(element: HTMLElement, pin: PinView): void {
  const classes = ["map-pin", `map-pin--${pin.kind}`];
  if (pin.ghost) {
    classes.push("map-pin--ghost");
  }
  if (pin.dimmed) {
    classes.push("map-pin--dimmed");
  }
  if (pin.rejected) {
    classes.push("map-pin--rejected");
  }
  if (pin.draggable) {
    classes.push("map-pin--draggable");
  }
  if (pin.selectedColor) {
    classes.push("map-pin--selected");
  }
  element.className = classes.join(" ");
  element.dataset.pinId = pin.id;
  element.setAttribute("aria-label", pin.label);
  if (pin.selectedColor) {
    element.style.setProperty("--pin-ring", pin.selectedColor);
  } else {
    element.style.removeProperty("--pin-ring");
  }
  if (pin.kind === "stop" && pin.dayColor) {
    element.style.setProperty("--pin-day", pin.dayColor);
  } else {
    element.style.removeProperty("--pin-day");
  }

  // 동선 중심 점과 검색 미리보기는 누를 수 없는 표시라서 키보드와 화면 낭독기가 건너뛴다. 이름은 목록에 있다.
  if (pin.kind === "center" || pin.kind === "preview") {
    element.tabIndex = -1;
    element.setAttribute("aria-hidden", "true");
  } else {
    element.removeAttribute("tabindex");
    element.removeAttribute("aria-hidden");
  }

  if (pin.kind === "center") {
    const label = span("map-pin-label");
    label.textContent = pin.label;
    element.replaceChildren(span("map-pin-center"), label);
    return;
  }

  if (pin.kind === "lodging" || pin.kind === "stay") {
    const pill = span("map-pin-pill");
    const text = span("map-pin-pill-text");
    text.textContent = pin.label;
    pill.append(createCategoryIcon("lodging"), text);
    element.replaceChildren(pill, span("map-pin-tail"));
    return;
  }

  const dot = span("map-pin-dot");
  if (pin.kind === "stop") {
    dot.textContent = String(pin.number ?? "");
  } else if (pin.kind === "confirmed") {
    dot.append(createCheckIcon());
  } else {
    dot.append(createCategoryIcon(pin.category));
  }
  const label = span("map-pin-label");
  label.textContent = pin.label;
  element.replaceChildren(dot, label);
}
