import { loadKakaoSdk } from "./loadKakaoSdk";

// 여행 기록(결정 0082)의 지도 한 장. 여행 화면의 MapView보다 훨씬 작다. 선과 번호만 그리고 누를 것이 없다.
// 사람이 찍은 좌표만 받는다. 카카오 핀의 좌표는 기록에 없다(결정 0007).

export interface RecapMapPoint {
  lat: number;
  lng: number;
  label: string;
}

export interface RecapMapLine {
  color: string;
  points: readonly RecapMapPoint[];
}

/** 점 하나만 있을 때의 확대 정도. 동네가 보인다 */
const SINGLE_POINT_LEVEL = 5;

/**
 * `container`에 지도를 그린다. 지운 뒤에는 돌려준 함수를 부른다.
 * SDK를 받지 못하면 던진다. 화면은 지도 없이 목록만 보여 준다.
 */
export async function drawRecapMap(
  container: HTMLElement,
  lines: readonly RecapMapLine[],
): Promise<() => void> {
  await loadKakaoSdk(import.meta.env.VITE_KAKAO_JS_KEY as string | undefined);
  const all = lines.flatMap((line) => line.points);
  const first = all[0];
  if (!first) {
    return () => undefined;
  }
  const map = new kakao.maps.Map(container, {
    center: new kakao.maps.LatLng(first.lat, first.lng),
    level: SINGLE_POINT_LEVEL,
  });
  if (all.length > 1) {
    const bounds = new kakao.maps.LatLngBounds();
    all.forEach((p) => bounds.extend(new kakao.maps.LatLng(p.lat, p.lng)));
    map.setBounds(bounds, 40, 40, 40, 40);
  }

  const drawn: { setMap(map: kakao.maps.Map | null): void }[] = [];
  for (const line of lines) {
    const path = line.points.map((p) => new kakao.maps.LatLng(p.lat, p.lng));
    if (path.length > 1) {
      drawn.push(
        new kakao.maps.Polyline({
          map,
          path,
          strokeColor: line.color,
          strokeWeight: 4,
          strokeOpacity: 0.85,
        }),
      );
    }
    for (const point of line.points) {
      const marker = document.createElement("span");
      marker.className = "recap-map-marker";
      marker.style.background = line.color;
      // 글로만 넣는다. 기록의 값은 HTML로 읽지 않는다.
      marker.textContent = point.label;
      drawn.push(
        new kakao.maps.CustomOverlay({
          map,
          position: new kakao.maps.LatLng(point.lat, point.lng),
          content: marker,
          xAnchor: 0.5,
          yAnchor: 0.5,
          clickable: false,
        }),
      );
    }
  }
  return () => {
    drawn.forEach((item) => item.setMap(null));
    container.replaceChildren();
  };
}
