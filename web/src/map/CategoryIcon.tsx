import { CATEGORY_ICONS, type PinCategory } from "./pinIcons";

/** 카테고리 아이콘. 목록의 칩처럼 React 안에서 그릴 때 쓴다. 지도 핀은 createCategoryIcon을 쓴다 */
export function CategoryIcon({
  category,
  size = 14,
}: {
  category: PinCategory;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-category={category}
    >
      {CATEGORY_ICONS[category].map((shape, index) => {
        switch (shape.tag) {
          case "path":
            return <path key={index} d={shape.d} />;
          case "rect":
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.width}
                height={shape.height}
                rx={shape.rx}
              />
            );
          case "circle":
            return (
              <circle
                key={index}
                cx={shape.cx}
                cy={shape.cy}
                r={shape.r}
                {...(shape.filled
                  ? { fill: "currentColor", stroke: "none" }
                  : {})}
              />
            );
        }
      })}
    </svg>
  );
}
