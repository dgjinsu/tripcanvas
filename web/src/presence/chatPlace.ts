// 커서 옆에 글 상자를 놓는 쪽(결정 0056). 남의 글과 내 입력칸이 같이 쓴다.
import type { Point } from "../map/mapView";
import type { Size } from "./edge";

/** 커서 끝에서 글 상자까지(px). presence.css의 화살표 너비와 이름표의 위 여백이다 */
const GAP_X = 18;
const GAP_Y = 16;

export interface ChatSide {
  /** 커서 왼쪽에 둔다 */
  left: boolean;
  /** 커서 위쪽에 둔다 */
  up: boolean;
}

/** 평소에는 오른쪽 아래에 둔다. 화면 끝에 걸리고 반대쪽에 자리가 있으면 그쪽에 둔다 */
export function chatSide(point: Point, size: Size, box: Size): ChatSide {
  return {
    left: point.x + GAP_X + box.width > size.width && point.x - box.width >= 0,
    up: point.y + GAP_Y + box.height > size.height && point.y - box.height >= 0,
  };
}
