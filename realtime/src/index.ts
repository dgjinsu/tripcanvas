import { readConfig } from "./config.js";
import { createRealtimeServer } from "./server.js";

const server = createRealtimeServer(readConfig());
await server.listen();
