// 주소 뒤에 붙인 값으로 창마다 다른 위치·확대·이름을 준다.
// 예: ?lat=37.5547&lng=126.9707&level=3&name=지수
import type { LatLng } from "./map/mapView";

const params = new URLSearchParams(location.search);

function num(value: string | null, fallback: number): number {
  const n = value === null ? NaN : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const COLORS = ["#e5484d", "#3e63dd", "#30a46c", "#f76b15", "#8e4ec6", "#0090ff"];
const NAMES = ["지수", "민준", "서연", "도윤", "하은", "시우"];
const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** 두 창이 같은 곳을 가리키는지 눈으로 맞춰 볼 기준점. 서울역 */
export const REFERENCE: LatLng = { lat: 37.5547, lng: 126.9707 };

export const config = {
  center: { lat: num(params.get("lat"), REFERENCE.lat), lng: num(params.get("lng"), REFERENCE.lng) },
  level: num(params.get("level"), 4),
  user: {
    id: crypto.randomUUID(),
    name: params.get("name") ?? pick(NAMES),
    color: params.get("color") ?? pick(COLORS),
  },
  room: params.get("room") ?? "spike-cursor-sync",
  /** layer: 내가 화면 좌표로 바꿔 그린다. custom: 카카오 CustomOverlay가 그린다 */
  render: params.get("render") === "custom" ? ("custom" as const) : ("layer" as const),
  /** 받은 위치 사이를 부드럽게 잇는다 */
  smooth: params.get("smooth") !== "0",
  /** 초당 최대 전송 횟수 */
  hz: num(params.get("hz"), 20),
  realtimeUrl:
    (import.meta.env.VITE_SPIKE_REALTIME_URL as string | undefined) ??
    `ws://${location.hostname}:1234`,
  kakaoKey: import.meta.env.VITE_KAKAO_JS_KEY as string | undefined,
};
