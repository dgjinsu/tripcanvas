// 카테고리 아이콘. 지도에서는 색이 아니라 아이콘으로 카테고리를 가른다(결정 0006).
// 선으로 그린 SVG만 쓴다. 이모지를 쓰지 않는다(design-rules.md).

/** 핀 카테고리. 이름과 값은 결정 0016의 `category` 필드와 같다 */
export type PinCategory =
  "lodging" | "food" | "cafe" | "sight" | "transport" | "other";

export const PIN_CATEGORIES: readonly PinCategory[] = [
  "lodging",
  "food",
  "cafe",
  "sight",
  "transport",
  "other",
];

export type IconShape =
  | { tag: "path"; d: string }
  | {
      tag: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      rx: number;
    }
  | { tag: "circle"; cx: number; cy: number; r: number; filled?: boolean };

/** viewBox 0 0 24 24, 선 굵기 2.2 기준 */
export const CATEGORY_ICONS: Record<PinCategory, readonly IconShape[]> = {
  // 집
  lodging: [{ tag: "path", d: "M3 11l9-7 9 7v9H3z" }],
  // 포크와 나이프
  food: [
    {
      tag: "path",
      d: "M7 3v8M4 3v5a3 3 0 006 0V3M7 11v10M17 3c-2 1-3 3-3 6v4h3M17 3v18",
    },
  ],
  // 컵
  cafe: [
    { tag: "path", d: "M4 9h12v5a5 5 0 01-5 5H9a5 5 0 01-5-5z" },
    { tag: "path", d: "M16 11h1.5a2.5 2.5 0 010 5H16" },
    { tag: "path", d: "M8 3v3M12 3v3" },
  ],
  // 카메라
  sight: [
    { tag: "rect", x: 3, y: 7, width: 18, height: 13, rx: 2 },
    { tag: "circle", cx: 12, cy: 13.5, r: 3.5 },
    { tag: "path", d: "M9 7l1.5-3h3L15 7" },
  ],
  // 기차
  transport: [
    { tag: "rect", x: 5, y: 3, width: 14, height: 14, rx: 3 },
    { tag: "path", d: "M5 10h14M9 17l-2 4M15 17l2 4" },
    { tag: "circle", cx: 9, cy: 13.5, r: 1, filled: true },
    { tag: "circle", cx: 15, cy: 13.5, r: 1, filled: true },
  ],
  // 점
  other: [{ tag: "circle", cx: 12, cy: 12, r: 3.5, filled: true }],
};

export const CATEGORY_LABELS: Record<PinCategory, string> = {
  lodging: "숙소",
  food: "맛집",
  cafe: "카페",
  sight: "관광",
  transport: "교통",
  other: "기타",
};

const SVG_NS = "http://www.w3.org/2000/svg";

/** DOM으로 아이콘을 만든다. 지도 핀처럼 React 밖에서 그릴 때 쓴다 */
export function createCategoryIcon(
  category: PinCategory,
  size = 14,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.dataset.category = category;
  for (const shape of CATEGORY_ICONS[category]) {
    const node = document.createElementNS(SVG_NS, shape.tag);
    for (const [name, value] of Object.entries(shape)) {
      if (name === "tag") {
        continue;
      }
      if (name === "filled") {
        if (value === true) {
          node.setAttribute("fill", "currentColor");
          node.setAttribute("stroke", "none");
        }
        continue;
      }
      node.setAttribute(name, String(value));
    }
    svg.appendChild(node);
  }
  return svg;
}
