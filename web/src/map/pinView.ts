// 지도에 그릴 핀의 뷰 모델과 그 모양. 모양은 design-rules.md의 '핀'을 따른다.
// 확정 핀(Day 색)과 숙소 확정은 M4·M6에서 더한다.
import { sameLatLng, type LatLng } from "./mapView";
import { createCategoryIcon, type PinCategory } from "./pinIcons";

/**
 * candidate: 후보. 흰 동그라미, 회색 테두리, 카테고리 아이콘.
 * lodging: 숙소 후보. 흰 알약에 검은 테두리.
 * preview: 검색 미리보기(아직 넣지 않음). 파란 점선 동그라미.
 */
export type PinKind = "candidate" | "lodging" | "preview";

export interface PinView {
  id: string;
  position: LatLng;
  category: PinCategory;
  /** 이름표 글. 표 수를 붙이려면 만드는 쪽이 붙인다(예: "국제시장 · 2표") */
  label: string;
  kind: PinKind;
  /** 남이 끄는 중이라 흐리게 그린다 */
  ghost?: boolean;
  /** 고른 사람의 색. 이 색으로 테두리를 두른다 */
  selectedColor?: string;
  /** 누른 채 끌어 옮길 수 있다. 직접 핀이고 편집 권한일 때만 켠다 */
  draggable?: boolean;
}

export function samePinView(a: PinView, b: PinView): boolean {
  return (
    a.id === b.id &&
    sameLatLng(a.position, b.position) &&
    a.category === b.category &&
    a.label === b.label &&
    a.kind === b.kind &&
    (a.ghost ?? false) === (b.ghost ?? false) &&
    (a.selectedColor ?? "") === (b.selectedColor ?? "") &&
    (a.draggable ?? false) === (b.draggable ?? false)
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

/**
 * 핀 요소의 안과 클래스를 뷰 모델대로 다시 채운다. 요소 자체는 그대로 둔다.
 * 끄는 중에 모양이 바뀌어도 포인터 잡기가 풀리지 않게 하려고다.
 */
export function renderPin(element: HTMLElement, pin: PinView): void {
  const classes = ["map-pin", `map-pin--${pin.kind}`];
  if (pin.ghost) {
    classes.push("map-pin--ghost");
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

  if (pin.kind === "lodging") {
    const pill = span("map-pin-pill");
    const text = span("map-pin-pill-text");
    text.textContent = pin.label;
    pill.append(createCategoryIcon("lodging"), text);
    element.replaceChildren(pill, span("map-pin-tail"));
    return;
  }

  const dot = span("map-pin-dot");
  dot.append(createCategoryIcon(pin.category));
  const label = span("map-pin-label");
  label.textContent = pin.label;
  element.replaceChildren(dot, label);
}
