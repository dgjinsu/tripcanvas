import type { CSSProperties } from "react";
import "./slots.css";

/** 동선 줄의 번호. 아직 정하지 않은 자리는 채우지 않고 점선 테두리만 그린다(결정 0062) */
export function StopNumber({
  number,
  color,
  open,
}: {
  number: number;
  color: string;
  open: boolean;
}) {
  return (
    <span
      className={
        open ? "pin-row-icon pin-row-open" : "pin-row-icon pin-row-number"
      }
      style={
        open
          ? ({ "--day-color": color } as CSSProperties)
          : { background: color }
      }
    >
      {number}
    </span>
  );
}
