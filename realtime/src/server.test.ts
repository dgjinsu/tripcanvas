import { HocuspocusProvider } from "@hocuspocus/provider";
import type { Server } from "@hocuspocus/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createRealtimeServer } from "./server.js";

function connect(url: string, name: string) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({ url, name, document });
  const synced = new Promise<void>((resolve) => {
    provider.on("synced", () => {
      resolve();
    });
  });
  return { document, provider, synced };
}

describe("실시간 서버", () => {
  let server: Server;
  let url: string;
  const providers: HocuspocusProvider[] = [];

  beforeEach(async () => {
    // 포트 0은 빈 포트를 아무거나 고른다.
    server = createRealtimeServer(
      { port: 0 },
      { quiet: true, stopOnSignals: false },
    );
    await server.listen();
    url = `ws://127.0.0.1:${String(server.address.port)}`;
  });

  afterEach(async () => {
    providers.splice(0).forEach((provider) => {
      provider.destroy();
    });
    await server.destroy();
  });

  it("같은 문서에 붙은 두 연결이 서로의 변경을 받는다", async () => {
    const a = connect(url, "trip:test");
    const b = connect(url, "trip:test");
    providers.push(a.provider, b.provider);
    await Promise.all([a.synced, b.synced]);

    const received = new Promise<void>((resolve) => {
      b.document.getMap("smoke").observe(() => {
        resolve();
      });
    });
    a.document.getMap("smoke").set("hello", "world");
    await received;

    expect(b.document.getMap("smoke").toJSON()).toEqual({ hello: "world" });
  });
});
