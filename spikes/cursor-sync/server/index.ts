// M1 기술 검증용 실시간 서버. 저장도 인증도 없다. 접속 상태(awareness)만 퍼뜨린다.
import { Server } from "@hocuspocus/server";

const port = Number(process.env.SPIKE_REALTIME_PORT ?? 1234);

// 초당 받은 접속 상태 메시지 수를 문서별로 센다. 보내는 쪽 제한(초당 20번)이 지켜지는지 본다.
const awarenessCount = new Map<string, number>();

const server = new Server({
  port,
  quiet: true,
  async onConnect({ documentName, socketId }) {
    console.log(`[연결] ${documentName} ${socketId}`);
  },
  async onDisconnect({ documentName, socketId }) {
    console.log(`[끊김] ${documentName} ${socketId}`);
  },
  async onAwarenessUpdate({ documentName, updated }) {
    if (updated.length === 0) return;
    awarenessCount.set(documentName, (awarenessCount.get(documentName) ?? 0) + 1);
  },
});

setInterval(() => {
  for (const [name, count] of awarenessCount) {
    if (count > 0) console.log(`[접속 상태] ${name} 초당 ${count}번`);
  }
  awarenessCount.clear();
}, 1000);

await server.listen();
console.log(`실시간 서버: ws://localhost:${port}`);
