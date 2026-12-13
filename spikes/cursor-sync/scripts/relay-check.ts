// 지도 없이 실시간 경로만 잰다: 보내기 제한, 서버 중계, 받는 쪽 지연, 마지막 위치.
// 실행: npm run dev:server 를 띄운 뒤 npx tsx scripts/relay-check.ts
import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { throttle, type PresenceState } from "../src/presence";

const url = process.env.SPIKE_REALTIME_URL ?? "ws://localhost:1234";
const room = `relay-check-${Date.now()}`;
const HZ = 20;
const MOUSE_HZ = 120; // 마우스 이벤트는 이보다 자주 온다고 가정한다
const DURATION_MS = 3000;

function connect(name: string) {
  const provider = new HocuspocusProvider({ url, name: room, document: new Y.Doc() });
  provider.setAwarenessField("user", { id: name, name, color: "#000" });
  return new Promise<HocuspocusProvider>((resolve) => provider.on("synced", () => resolve(provider)));
}

const [a, b] = await Promise.all([connect("A"), connect("B")]);

const latencies: number[] = [];
let lastReceived: { lat: number; lng: number } | null = null;
b.awareness!.on("change", () => {
  const state = b.awareness!.getStates().get(a.awareness!.clientID) as PresenceState | undefined;
  if (!state?.cursor) return;
  latencies.push(Date.now() - state.cursor.t);
  lastReceived = { lat: state.cursor.lat, lng: state.cursor.lng };
});

let sent = 0;
let lastSent = { lat: 0, lng: 0 };
const send = throttle(1000 / HZ, (lat: number, lng: number) => {
  sent += 1;
  lastSent = { lat, lng };
  a.setAwarenessField("cursor", { lat, lng, t: Date.now() });
});

const start = Date.now();
let i = 0;
await new Promise<void>((resolve) => {
  const timer = setInterval(() => {
    i += 1;
    send(37.55 + i * 1e-5, 126.97 + i * 1e-5);
    if (Date.now() - start >= DURATION_MS) {
      clearInterval(timer);
      resolve();
    }
  }, 1000 / MOUSE_HZ);
});
const finalInput = { lat: 37.55 + i * 1e-5, lng: 126.97 + i * 1e-5 };

await new Promise((r) => setTimeout(r, 500));

const sorted = [...latencies].sort((x, y) => x - y);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
console.log(
  JSON.stringify(
    {
      mouseEvents: i,
      sent,
      sentPerSecond: +(sent / (DURATION_MS / 1000)).toFixed(1),
      received: latencies.length,
      latencyMs: { p50: pct(0.5), p95: pct(0.95), max: sorted.at(-1) },
      finalPositionDelivered:
        lastReceived !== null &&
        (lastReceived as { lat: number }).lat === finalInput.lat &&
        lastSent.lat === finalInput.lat,
    },
    null,
    2,
  ),
);

a.destroy();
b.destroy();
process.exit(0);
