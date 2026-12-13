import { useEffect, useRef, useState } from "react";
import { config } from "./config";
import { loadKakaoSdk } from "./map/mapView";
import { startSession, type Hud } from "./session";

const fmt = (n: number) => n.toFixed(5);

export function App() {
  const mapRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "no-key" | "error" | "ready">(
    config.kakaoKey ? "loading" : "no-key",
  );
  const [error, setError] = useState("");
  const [hud, setHud] = useState<Hud | null>(null);

  useEffect(() => {
    if (!config.kakaoKey) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    loadKakaoSdk(config.kakaoKey)
      .then(() => {
        if (cancelled) return;
        stop = startSession(mapRef.current!, layerRef.current!, setHud);
        setStatus("ready");
      })
      .catch((e: Error) => {
        setError(e.message);
        setStatus("error");
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  return (
    <div className="app">
      <div className="map-wrap">
        <div ref={mapRef} className="map" />
        <div ref={layerRef} className="cursor-layer" />
        {status !== "ready" && (
          <div className="notice">
            {status === "loading" && "카카오맵을 불러오는 중"}
            {status === "no-key" && (
              <>
                저장소 루트의 <code>.env</code>에 <code>VITE_KAKAO_JS_KEY</code>를 넣고 다시 실행한다.
                <br />
                카카오 개발자 콘솔의 Web 플랫폼에 <code>http://localhost:5173</code>을 등록해야 한다.
              </>
            )}
            {status === "error" && error}
          </div>
        )}
      </div>

      <aside className="hud">
        <div className="me">
          <span className="dot" style={{ background: config.user.color }} />
          {config.user.name}
          <span className={`conn conn-${hud?.connection ?? "connecting"}`}>{hud?.connection ?? "connecting"}</span>
        </div>
        <dl>
          <dt>방</dt>
          <dd>{config.room}</dd>
          <dt>그리기</dt>
          <dd>
            {config.render === "layer" ? "직접 그리기" : "CustomOverlay"} · 보간 {config.smooth ? "켬" : "끔"}
          </dd>
          <dt>내 지도</dt>
          <dd>
            {hud ? `${fmt(hud.view.center.lat)}, ${fmt(hud.view.center.lng)} · 레벨 ${hud.view.level}` : "-"}
          </dd>
          <dt>내 커서</dt>
          <dd>{hud?.mine ? `${fmt(hud.mine.lat)}, ${fmt(hud.mine.lng)}` : "지도 밖"}</dd>
          <dt>보낸 횟수</dt>
          <dd>초당 {hud?.sentPerSecond ?? 0}번 (최대 {config.hz})</dd>
        </dl>
        <h3>다른 사람</h3>
        {hud?.remotes.length ? (
          <ul>
            {hud.remotes.map((r) => (
              <li key={r.name + r.color}>
                <span className="dot" style={{ background: r.color }} />
                {r.name} · {fmt(r.target.lat)}, {fmt(r.target.lng)}
                <br />
                <small>
                  지연 {r.latency}ms · {r.edge ? "화면 밖" : "화면 안"}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">다른 창을 열어 지도 위에서 마우스를 움직인다.</p>
        )}
      </aside>
    </div>
  );
}
