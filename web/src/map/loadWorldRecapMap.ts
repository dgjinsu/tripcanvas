import type { RecapMapLine } from "./kakaoRecapMap";

/**
 * 해외 여행 기록의 지도(결정 0088). MapLibre는 크니까 그릴 때 받는다.
 * 받지 못하면 던진다. 화면은 지도 없이 목록만 보여 준다.
 */
export async function drawWorldRecap(
  container: HTMLElement,
  lines: readonly RecapMapLine[],
): Promise<() => void> {
  const { drawWorldRecapMap } = await import("./worldRecapMap");
  return drawWorldRecapMap(container, lines);
}
