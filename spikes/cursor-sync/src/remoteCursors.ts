// 다른 사람의 커서를 받은 위도·경도에서 내 지도의 화면 좌표로 바꿔 그린다.
import type { Awareness } from "y-protocols/awareness";
import type { AnchoredElement, LatLng, MapView } from "./map/mapView";
import type { Participant, PresenceState } from "./presence";

type Remote = {
  clientId: number;
  user: Participant;
  target: LatLng;
  shown: LatLng;
  element: HTMLElement;
  anchored: AnchoredElement | null;
  edge: boolean;
  /** 보낸 시각부터 받은 시각까지(ms). 지수 이동 평균 */
  latency: number;
  updates: number;
};

export type RemoteSnapshot = {
  name: string;
  color: string;
  target: LatLng;
  point: { x: number; y: number };
  edge: boolean;
  latency: number;
  updates: number;
};

const EDGE_MARGIN = 18;
/** 부드럽게 따라가는 정도. 작을수록 빨리 붙는다 */
const SMOOTH_TAU_MS = 45;

export function startRemoteCursors(options: {
  awareness: Awareness;
  map: MapView;
  layer: HTMLElement;
  mode: "layer" | "custom";
  smooth: boolean;
}): { stop: () => void; snapshot: () => RemoteSnapshot[] } {
  const { awareness, map, layer, mode, smooth } = options;
  const remotes = new Map<number, Remote>();

  const createElement = (remote: Pick<Remote, "user">) => {
    const element = document.createElement("div");
    element.className = "cursor";
    element.style.setProperty("--color", remote.user.color);
    element.innerHTML = `
      <svg class="cursor-arrow" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <path d="M2 2 L16 8 L9 10 L7 16 Z" fill="var(--color)" stroke="white" stroke-width="1.5" stroke-linejoin="round"/>
      </svg>
      <span class="cursor-label"></span>`;
    element.querySelector(".cursor-label")!.textContent = remote.user.name;
    return element;
  };

  const remove = (clientId: number) => {
    const remote = remotes.get(clientId);
    if (!remote) return;
    remote.anchored?.remove();
    remote.element.remove();
    remotes.delete(clientId);
  };

  const onChange = () => {
    const states = awareness.getStates() as Map<number, PresenceState>;
    const now = Date.now();

    for (const clientId of remotes.keys()) {
      if (!states.get(clientId)?.cursor) remove(clientId);
    }

    for (const [clientId, state] of states) {
      if (clientId === awareness.clientID) continue;
      const { user, cursor } = state;
      if (!user || !cursor) continue;
      const target = { lat: cursor.lat, lng: cursor.lng };
      const latency = Math.max(0, now - cursor.t);

      const existing = remotes.get(clientId);
      if (existing) {
        if (existing.target.lat !== target.lat || existing.target.lng !== target.lng) {
          existing.target = target;
          existing.latency = existing.latency * 0.8 + latency * 0.2;
          existing.updates += 1;
        }
        continue;
      }

      const element = createElement({ user });
      const remote: Remote = {
        clientId,
        user,
        target,
        shown: target,
        element,
        anchored: null,
        edge: false,
        latency,
        updates: 1,
      };
      if (mode === "custom") {
        remote.anchored = map.addAnchored(element, target);
      } else {
        element.addEventListener("click", () => {
          if (remote.edge) map.panTo(remote.target);
        });
        layer.appendChild(element);
      }
      remotes.set(clientId, remote);
    }
  };

  const place = (remote: Remote) => {
    const point = map.toPoint(remote.shown);
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    const inside = point.x >= 0 && point.x <= width && point.y >= 0 && point.y <= height;
    remote.edge = !inside;
    remote.element.classList.toggle("edge", !inside);

    if (inside) {
      remote.element.style.transform = `translate(${point.x}px, ${point.y}px)`;
      return;
    }
    // 화면 밖이면 가장자리에 붙이고 화살표를 그쪽으로 돌린다.
    const x = Math.min(Math.max(point.x, EDGE_MARGIN), width - EDGE_MARGIN);
    const y = Math.min(Math.max(point.y, EDGE_MARGIN), height - EDGE_MARGIN);
    const angle = Math.atan2(point.y - height / 2, point.x - width / 2);
    remote.element.style.transform = `translate(${x}px, ${y}px)`;
    remote.element.style.setProperty("--angle", `${angle}rad`);
  };

  let frame = 0;
  let lastTime = performance.now();
  const tick = (time: number) => {
    const dt = time - lastTime;
    lastTime = time;
    const k = smooth ? 1 - Math.exp(-dt / SMOOTH_TAU_MS) : 1;

    for (const remote of remotes.values()) {
      const { shown, target } = remote;
      const moved = shown.lat !== target.lat || shown.lng !== target.lng;
      if (moved) {
        const next = {
          lat: shown.lat + (target.lat - shown.lat) * k,
          lng: shown.lng + (target.lng - shown.lng) * k,
        };
        const close = Math.abs(next.lat - target.lat) < 1e-7 && Math.abs(next.lng - target.lng) < 1e-7;
        remote.shown = close ? target : next;
      }
      if (mode === "layer") {
        // 지도가 움직이면 같은 위도·경도도 화면 좌표가 바뀌므로 매 프레임 다시 계산한다.
        place(remote);
      } else if (moved) {
        remote.anchored?.setPosition(remote.shown);
      }
    }
    frame = requestAnimationFrame(tick);
  };

  awareness.on("change", onChange);
  onChange();
  frame = requestAnimationFrame(tick);

  return {
    snapshot: () =>
      [...remotes.values()].map((remote) => ({
        name: remote.user.name,
        color: remote.user.color,
        target: remote.target,
        point: map.toPoint(remote.target),
        edge: remote.edge,
        latency: Math.round(remote.latency),
        updates: remote.updates,
      })),
    stop: () => {
      cancelAnimationFrame(frame);
      awareness.off("change", onChange);
      for (const clientId of [...remotes.keys()]) remove(clientId);
    },
  };
}
