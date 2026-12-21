import { AccessWatcher, PostgresAccess } from "./access.js";
import { readConfig } from "./config.js";
import { createRealtimeServer, recheckConnections } from "./server.js";
import { createPool, PostgresStorage } from "./storage.js";

const config = readConfig();
const pool = createPool(config.postgres);
const storage = new PostgresStorage(pool);
const access = new PostgresAccess(pool);
try {
  await storage.check();
  await access.check();
} catch (error) {
  await storage.close();
  throw error;
}

// 만든 사람이 참여자를 내보내거나 여행을 지우면 API 서버가 알린다. 그 여행의 열린 연결을 다시 본다(결정 0036).
// 서버를 만들기 전에는 열린 연결이 없으니 알림을 받아도 할 일이 없다.
let recheck: (tripId: string | null) => void = () => undefined;
const watcher = new AccessWatcher(config.postgres, (tripId) => {
  recheck(tripId);
});
const server = createRealtimeServer(config, storage, access, {
  beforeClose: () => watcher.close(),
});
recheck = (tripId) => {
  void recheckConnections(server.hocuspocus, access, tripId);
};
await watcher.start();
await server.listen();
