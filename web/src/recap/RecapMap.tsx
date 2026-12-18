import { useEffect, useRef, useState, type ReactNode } from "react";
import { drawRecapMap, type RecapMapLine } from "../map/kakaoRecapMap";

export type DrawRecapMap = typeof drawRecapMap;

/**
 * 기록의 지도 한 장. Day 색 선과 번호만 그린다(결정 0082).
 * 지도를 받지 못하면 설명까지 모두 비우고 목록만 남긴다. 기록을 읽는 데 지도는 없어도 된다.
 */
export function RecapMap({
  lines,
  caption,
  draw = drawRecapMap,
}: {
  lines: readonly RecapMapLine[];
  /** 지도 밑의 설명. 지도를 그리지 못하면 함께 숨긴다 */
  caption?: ReactNode;
  /** 테스트가 바꿔 끼운다 */
  draw?: DrawRecapMap;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const container = box.current;
    if (!container || lines.length === 0) {
      return;
    }
    let active = true;
    let erase: (() => void) | null = null;
    draw(container, lines).then(
      (cleanup) => {
        if (active) {
          erase = cleanup;
        } else {
          cleanup();
        }
      },
      () => {
        if (active) {
          setFailed(true);
        }
      },
    );
    return () => {
      active = false;
      erase?.();
    };
  }, [lines, draw]);

  if (failed || lines.length === 0) {
    return null;
  }
  return (
    <figure className="recap-figure">
      <div
        ref={box}
        className="recap-map"
        role="img"
        aria-label="Day마다 간 곳을 이은 지도"
      />
      {caption && <figcaption className="sub small">{caption}</figcaption>}
    </figure>
  );
}
