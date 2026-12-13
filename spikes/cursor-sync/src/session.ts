// 지도, 실시간 연결, 내 커서, 다른 사람 커서를 한데 묶는다.
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { config, REFERENCE } from "./config";
import { createKakaoMapView, type LatLng } from "./map/mapView";
import { startLocalCursor } from "./localCursor";
import { startRemoteCursors, type RemoteSnapshot } from "./remoteCursors";
import type { CursorState } from "./presence";

export type Hud = {
  connection: string;
  view: { center: LatLng; level: number };
  mine: CursorState;
  sentPerSecond: number;
  remotes: RemoteSnapshot[];
};

declare global {
  interface Window {
    /** 두 창 확인을 자동으로 할 때 쓰는 손잡이 */
    __spike?: {
      sendCursor: (lat: number, lng: number) => void;
      clearCursor: () => void;
      remotes: () => RemoteSnapshot[];
      toPoint: (lat: number, lng: number) => { x: number; y: number };
      view: () => { center: LatLng; level: number };
      connection: () => string;
    };
  }
}

export function startSession(mapElement: HTMLElement, layer: HTMLElement, onHud: (hud: Hud) => void) {
  const map = createKakaoMapView(mapElement, { center: config.center, level: config.level });

  // 기준점: 두 창에서 커서가 같은 곳을 가리키는지 맞춰 보는 표시
  const reference = document.createElement("div");
  reference.className = "reference";
  reference.textContent = "서울역";
  map.addAnchored(reference, REFERENCE);

  const document_ = new Y.Doc();
  const provider = new HocuspocusProvider({ url: config.realtimeUrl, name: config.room, document: document_ });
  let connection = "connecting";
  provider.on("status", ({ status }: { status: string }) => {
    connection = status;
  });
  provider.setAwarenessField("user", config.user);

  let sent = 0;
  const send = (cursor: CursorState) => {
    provider.setAwarenessField("cursor", cursor);
    sent += 1;
  };

  const local = startLocalCursor({ map, hz: config.hz, send });
  const remotes = startRemoteCursors({
    awareness: provider.awareness!,
    map,
    layer,
    mode: config.render,
    smooth: config.smooth,
  });

  window.__spike = {
    sendCursor: (lat, lng) => send({ lat, lng, t: Date.now() }),
    clearCursor: () => send(null),
    remotes: () => remotes.snapshot(),
    toPoint: (lat, lng) => map.toPoint({ lat, lng }),
    view: () => map.getView(),
    connection: () => connection,
  };

  let sentPerSecond = 0;
  const rateTimer = setInterval(() => {
    sentPerSecond = sent;
    sent = 0;
  }, 1000);
  const hudTimer = setInterval(() => {
    onHud({
      connection,
      view: map.getView(),
      mine: local.current(),
      sentPerSecond,
      remotes: remotes.snapshot(),
    });
  }, 250);

  return () => {
    clearInterval(rateTimer);
    clearInterval(hudTimer);
    local.stop();
    remotes.stop();
    provider.destroy();
    document_.destroy();
    delete window.__spike;
  };
}
