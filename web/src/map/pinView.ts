// 지도에 그릴 핀의 뷰 모델과 그 모양. 모양은 design-rules.md의 '핀'을 따른다.
import { sameLatLng, type LatLng } from "./mapView";
import { createCategoryIcon, type PinCategory } from "./pinIcons";

/**
 * candidate: 후보. 흰 동그라미, 회색 테두리, 카테고리 아이콘.
 * stop: 확정해 동선에 들어간 핀. Day 색으로 채운 동그라미에 순서 번호.
 * confirmed: Day가 없는 확정 핀. `#3B424D`로 채운 동그라미에 흰 체크(결정 0021).
 * lodging: 숙소 후보. 흰 동그라미에 검은 테두리와 집 아이콘. 탈락이면 `rejected`로 흐리게 하고 이름에 줄을 긋는다.
 * stay: 확정한 숙소. 검은 동그라미에 흰 집 아이콘.
 * preview: 검색 미리보기(아직 넣지 않음). 파란 점선 동그라미.
 * center: 동선 중심 점(F-13). 문서의 핀이 아니고 누를 수 없다.
 *
 * 이름표는 늘 그려 두고 CSS로 감춘다. 마우스를 올리거나, 초점이 오거나, 카드를 열었을 때만 보인다(결정 0071).
 * 왼쪽 목록에서 그 줄에 마우스를 올려도 보인다. 그 클래스(`map-pin--linked`)는 핀 층이 붙인다(결정 0073).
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
  /** 내가 카드를 열어 둔 핀이라 이름표를 보여 준다 */
  open?: boolean;
  /** 탈락한 숙소 후보(F-13). 흐리게 하고 이름에 줄을 긋는다 */
  rejected?: boolean;
  /** 고른 사람의 색. 이 색으로 테두리를 두른다 */
  selectedColor?: string;
  /** 누른 채 끌어 옮길 수 있다. 직접 핀이고 편집 권한일 때만 켠다 */
  draggable?: boolean;
  /** stop일 때 Day 색과 그 Day 안의 순서 번호(1부터) */
  dayColor?: string;
  number?: number;
  /** 화면에서 가까운 핀과 숫자 동그라미 하나로 묶어도 된다(결정 0074). 모양에는 쓰지 않는다 */
  clusterable?: boolean;
}

export function samePinView(a: PinView, b: PinView): boolean {
  return (
    a.id === b.id &&
    sameLatLng(a.position, b.position) &&
    a.category === b.category &&
    a.label === b.label &&
    a.kind === b.kind &&
    (a.ghost ?? false) === (b.ghost ?? false) &&
    (a.open ?? false) === (b.open ?? false) &&
    (a.rejected ?? false) === (b.rejected ?? false) &&
    (a.selectedColor ?? "") === (b.selectedColor ?? "") &&
    (a.draggable ?? false) === (b.draggable ?? false) &&
    (a.dayColor ?? "") === (b.dayColor ?? "") &&
    (a.number ?? 0) === (b.number ?? 0) &&
    (a.clusterable ?? false) === (b.clusterable ?? false)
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
  if (pin.open) {
    classes.push("map-pin--open");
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
  // 동선 핀은 동그라미에 번호가 보인다. 보이는 글을 이름 앞에 둬 음성으로도 누를 수 있게 한다(결정 0111).
  element.setAttribute(
    "aria-label",
    pin.kind === "stop" && pin.number !== undefined
      ? `${pin.number} ${pin.label}`
      : pin.label,
  );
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
  // 번호와 이름표 사이의 띄어쓰기. 이름표는 떠 있어서 줄 끝의 빈칸은 화면에 자리를 차지하지 않는다.
  // 이름표가 보일 때 보이는 글이 "1부산역"으로 붙지 않고 이름(`1 부산역`)과 같아진다.
  element.replaceChildren(dot, " ", label);
}
