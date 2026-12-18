import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { loadKakaoMap } from "./kakaoMapView";
import "./map.css";
import {
  INITIAL_VIEW,
  MAP_AREA_ATTRIBUTE,
  type MapLoader,
  type MapView,
  type MapViewState,
} from "./mapView";

type Status = "loading" | "ready" | "failed";

/**
 * 지도 상자를 띄우고 지도 어댑터(MapView)를 넘겨준다. 부모 크기를 가득 채운다.
 * children은 지도가 준비되면 지도 위 층으로 그린다(핀 층, 커서 층 등).
 * 지도 상자 안쪽 DOM은 지도 라이브러리의 것이라 React가 그리지 않는다.
 */
export function MapCanvas({
  loadMap = loadKakaoMap,
  initialView = INITIAL_VIEW,
  onReady,
  failedNote,
  onFailed,
  children,
}: {
  /** 테스트는 가짜 지도를 넘긴다. 기본은 카카오맵이다 */
  loadMap?: MapLoader;
  /** 처음 한 번만 쓴다 */
  initialView?: MapViewState;
  /** 지도를 만들었을 때와 치울 때(null) 부른다 */
  onReady?: (map: MapView | null) => void;
  /**
   * 지도를 불러오지 못했을 때 `다시 시도` 대신 보여 줄 글. 인터넷이 없을 때 쓴다(결정 0077).
   * null이면 아무것도 보이지 않는다. 부르는 쪽이 다른 자리에 알린다
   */
  failedNote?: string | null;
  /** 지도를 불러오지 못했을 때 부른다 */
  onFailed?: () => void;
  children?: (map: MapView) => ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [initial] = useState(initialView);
  const [map, setMap] = useState<MapView | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [attempt, setAttempt] = useState(0);
  const onReadyRef = useRef(onReady);
  const onFailedRef = useRef(onFailed);

  useLayoutEffect(() => {
    onReadyRef.current = onReady;
    onFailedRef.current = onFailed;
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) {
      return;
    }
    let active = true;
    let created: MapView | null = null;
    const fail = (error: unknown) => {
      if (active) {
        console.error("지도를 불러오지 못했다", error);
        setStatus("failed");
        onFailedRef.current?.();
      }
    };
    loadMap().then((create) => {
      if (!active) {
        return;
      }
      try {
        created = create(box, initial);
      } catch (error) {
        fail(error);
        return;
      }
      setMap(created);
      setStatus("ready");
      onReadyRef.current?.(created);
    }, fail);
    return () => {
      active = false;
      if (created) {
        created.destroy();
        setMap(null);
        onReadyRef.current?.(null);
      }
    };
  }, [loadMap, initial, attempt]);

  const retry = () => {
    setStatus("loading");
    setAttempt((n) => n + 1);
  };

  return (
    <div className="map-canvas" {...{ [MAP_AREA_ATTRIBUTE]: "" }}>
      <div ref={boxRef} className="map-box" data-testid="map-box" />
      {map && children?.(map)}
      {status === "loading" && (
        <div className="map-status" role="status">
          지도를 불러오는 중이에요.
        </div>
      )}
      {status === "failed" && failedNote != null && (
        <div className="map-status" role="status">
          <p>{failedNote}</p>
        </div>
      )}
      {status === "failed" && failedNote === undefined && (
        <div className="map-status" role="alert">
          <p>지도를 불러오지 못했어요</p>
          <button type="button" className="btn" onClick={retry}>
            다시 시도
          </button>
        </div>
      )}
    </div>
  );
}
