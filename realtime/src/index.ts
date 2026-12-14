import { readConfig } from "./config.js";
import { createRealtimeServer } from "./server.js";
import { createPool, PostgresStorage } from "./storage.js";

const config = readConfig();
const storage = new PostgresStorage(createPool(config.postgres));
try {
  await storage.check();
} catch (error) {
  await storage.close();
  throw error;
}
const server = createRealtimeServer(config, storage);
await server.listen();
