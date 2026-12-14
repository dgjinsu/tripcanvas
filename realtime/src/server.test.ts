import { HocuspocusProvider } from "@hocuspocus/provider";
import type { Server } from "@hocuspocus/server";
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { SignJWT } from "jose";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { connect as connectTcp } from "node:net";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as Y from "yjs";
import type { PostgresConfig } from "./config.js";
import {
  createRealtimeServer,
  REALTIME_PATH,
  type RealtimeContext,
  STORE_DEBOUNCE_MS,
  STORE_MAX_DEBOUNCE_MS,
} from "./server.js";
import { createPool, PostgresStorage } from "./storage.js";
import { type Role, TOKEN_ISSUER, tripDocumentName } from "./token.js";

const SECRET = new TextEncoder().encode("test-secret-0123456789abcdef-0123");

// 스키마는 api의 Flyway 마이그레이션 그대로 만든다(결정 0013).
const MIGRATIONS = new URL(
  "../../api/src/main/resources/db/migration/",
  import.meta.url,
);

/** Flyway 파일 이름 `V{버전}__{설명}.sql`의 버전을 숫자 배열로 읽는다. */
function migrationVersion(file: string): number[] {
  const version = /^V([\d._]+)__/.exec(file)?.[1] ?? "";
  return version.split(/[._]/).map(Number);
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

async function migrate(db: Pool): Promise<void> {
  const files = (await readdir(MIGRATIONS))
    .filter((file) => /^V[\d._]+__.+\.sql$/.test(file))
    .sort((a, b) => compareVersions(migrationVersion(a), migrationVersion(b)));
  for (const file of files) {
    await db.query(await readFile(new URL(file, MIGRATIONS), "utf8"));
  }
  // TODO(api V2): api의 V2 마이그레이션이 main에 들어오면 아래를 지운다.
  // V2가 없을 때만 결정 0014 'DB' 절의 trip_summary를 직접 만든다.
  await db.query(`
    create table if not exists trip_summary (
      trip_id    uuid        primary key references trip (id) on delete cascade,
      pin_count  integer     not null check (pin_count >= 0),
      updated_at timestamptz not null
    )`);
}

let container: StartedPostgreSqlContainer;
let postgres: PostgresConfig;
/** 확인용 연결. 서버가 쓰는 연결과 따로 둔다. */
let db: Pool;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18-alpine").start();
  postgres = {
    host: container.getHost(),
    port: container.getPort(),
    database: container.getDatabase(),
    user: container.getUsername(),
    password: container.getPassword(),
  };
  db = createPool(postgres);
  await migrate(db);
}, 180_000);

afterAll(async () => {
  await db.end();
  await container.stop();
});

const servers: Server<RealtimeContext>[] = [];
const providers: HocuspocusProvider[] = [];

afterEach(async () => {
  providers.splice(0).forEach((provider) => {
    provider.destroy();
  });
  await Promise.all(servers.splice(0).map((server) => server.destroy()));
});

/** 서버를 빈 포트에 띄운다. 끝낼 때 storage도 닫힌다. */
async function startServer() {
  const server = createRealtimeServer(
    { port: 0, jwtSecret: SECRET },
    new PostgresStorage(createPool(postgres)),
    { quiet: true, stopOnSignals: false },
  );
  servers.push(server);
  await server.listen();
  const origin = `ws://127.0.0.1:${String(server.address.port)}`;
  return { server, origin, url: `${origin}${REALTIME_PATH}` };
}

interface TokenOptions {
  tripId: string;
  role?: Role;
  participantId?: string;
  secret?: Uint8Array;
  issuer?: string;
  expiresInSeconds?: number;
}

function token({
  tripId,
  role = "EDIT",
  participantId = randomUUID(),
  secret = SECRET,
  issuer = TOKEN_ISSUER,
  expiresInSeconds = 3600,
}: TokenOptions): Promise<string> {
  return new SignJWT({ trip: tripId, role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setSubject(participantId)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + expiresInSeconds)
    .sign(secret);
}

function connect(url: string, name: string, token: string) {
  const document = new Y.Doc();
  const provider = new HocuspocusProvider({ url, name, document, token });
  providers.push(provider);
  const synced = new Promise<void>((resolve) => {
    provider.on("synced", () => {
      resolve();
    });
  });
  const authenticated = new Promise<string>((resolve) => {
    provider.on("authenticated", ({ scope }: { scope: string }) => {
      resolve(scope);
    });
  });
  const authenticationFailed = new Promise<string>((resolve) => {
    provider.on("authenticationFailed", ({ reason }: { reason: string }) => {
      resolve(reason);
    });
  });
  return { document, provider, synced, authenticated, authenticationFailed };
}

/** 핀 하나를 만든다. 핀은 필드를 담은 맵이고, 만드는 사람이 한 트랜잭션에서 만든다. */
function addPin(document: Y.Doc, name: string): string {
  const pinId = randomUUID();
  document.transact(() => {
    const pin = new Y.Map<unknown>();
    document.getMap("pins").set(pinId, pin);
    pin.set("name", name);
  });
  return pinId;
}

/** 공급자가 보낸 변경을 서버가 모두 받아 적용할 때까지 기다린다. */
async function untilServerApplied(provider: HocuspocusProvider) {
  await vi.waitFor(() => {
    expect(provider.hasUnsyncedChanges).toBe(false);
  });
}

async function insertTrip(tripId: string) {
  await db.query(
    `insert into trip (id, title, start_date, end_date, region)
     values ($1, '테스트 여행', '2027-01-10', '2027-01-12', '부산')`,
    [tripId],
  );
}

async function storedDocument(name: string): Promise<Y.Doc | null> {
  const result = await db.query<{ state: Buffer }>(
    "select state from yjs_document where name = $1",
    [name],
  );
  const state = result.rows[0]?.state;
  if (state === undefined) return null;
  const document = new Y.Doc();
  Y.applyUpdate(document, state);
  return document;
}

async function tripSummary(tripId: string) {
  const result = await db.query<{ pin_count: number; updated_at: Date }>(
    "select pin_count, updated_at from trip_summary where trip_id = $1",
    [tripId],
  );
  return result.rows[0] ?? null;
}

/** 소켓이 열리면 "open", 서버가 업그레이드를 거절하면 "rejected"다. */
function openSocket(url: string): Promise<"open" | "rejected"> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    socket.addEventListener("open", () => {
      socket.close();
      resolve("open");
    });
    socket.addEventListener("error", () => {
      resolve("rejected");
    });
  });
}

describe("경로", () => {
  it(`${REALTIME_PATH}에서 WebSocket을 받는다`, async () => {
    const { origin } = await startServer();

    expect(await openSocket(`${origin}/realtime`)).toBe("open");
    expect(await openSocket(`${origin}/realtime?x=1`)).toBe("open");
  });

  it(`${REALTIME_PATH}가 아닌 경로는 거절한다`, async () => {
    const { origin } = await startServer();

    expect(await openSocket(`${origin}/`)).toBe("rejected");
    expect(await openSocket(`${origin}/realtime/x`)).toBe("rejected");
    expect(await openSocket(`${origin}/other`)).toBe("rejected");
  });

  it("읽을 수 없는 요청 주소로 업그레이드해도 서버가 죽지 않는다", async () => {
    const { server, origin } = await startServer();

    // URL로 읽으면 던지는 요청 대상이다.
    await new Promise<void>((resolve) => {
      const socket = connectTcp(server.address.port, "127.0.0.1", () => {
        socket.write(
          [
            "GET http://[ HTTP/1.1",
            "Host: localhost",
            "Connection: Upgrade",
            "Upgrade: websocket",
            "Sec-WebSocket-Version: 13",
            "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
            "",
            "",
          ].join("\r\n"),
        );
      });
      socket.on("error", () => undefined);
      // 응답을 읽어 버려야 끝(end)을 받고 닫힌다.
      socket.resume();
      socket.on("close", () => {
        resolve();
      });
    });

    expect(await openSocket(`${origin}/realtime`)).toBe("open");
  });
});

describe("토큰 확인", () => {
  it("편집 권한 토큰이면 읽고 쓰는 연결로 받는다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();

    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );

    expect(await client.authenticated).toBe("read-write");
    await client.synced;
  });

  it.each([
    {
      case: "다른 키로 서명한 토큰은",
      options: { secret: new TextEncoder().encode("x".repeat(40)) },
    },
    { case: "만료된 토큰은", options: { expiresInSeconds: -60 } },
    { case: "iss가 다른 토큰은", options: { issuer: "someone-else" } },
    { case: "다른 여행의 토큰은", options: { tripId: randomUUID() } },
  ])("$case 거절한다", async ({ options }) => {
    const { server, url } = await startServer();
    const tripId = randomUUID();

    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, ...options }),
    );

    expect(await client.authenticationFailed).toBe("permission-denied");
    // 거절한 연결은 문서를 열지 않는다.
    expect(server.hocuspocus.getDocumentsCount()).toBe(0);
  });

  it("여행 문서가 아닌 이름은 거절한다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const validToken = await token({ tripId });

    for (const name of [`page:${randomUUID()}`, tripId, `trip:${tripId}:x`]) {
      const client = connect(url, name, validToken);
      expect(await client.authenticationFailed).toBe("permission-denied");
    }
  });

  it("토큰이 없으면 거절한다", async () => {
    const { url } = await startServer();
    const client = connect(url, tripDocumentName(randomUUID()), "");

    expect(await client.authenticationFailed).toBe("permission-denied");
  });
});

describe("보기 권한", () => {
  it("보기 권한의 변경은 다른 사람에게 퍼지지 않고 저장되지도 않는다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const editor = connect(url, name, await token({ tripId, role: "EDIT" }));
    const viewer = connect(url, name, await token({ tripId, role: "VIEW" }));
    await Promise.all([editor.synced, viewer.synced]);
    expect(await viewer.authenticated).toBe("readonly");

    // 보는 사람이 자기 문서를 고친다. 서버는 이 변경을 받지 않는다.
    const viewerPinId = addPin(viewer.document, "보는 사람이 넣은 핀");
    // 같은 연결로 뒤따라 보낸 접속 상태가 편집자에게 오면 서버가 앞의 변경을 이미 처리한 것이다.
    const editorAwareness = editor.provider.awareness;
    if (editorAwareness === null) throw new Error("awareness가 없다");
    const viewerSentAfterEdit = new Promise<void>((resolve) => {
      editorAwareness.on("change", () => {
        for (const state of editorAwareness.getStates().values()) {
          if (state.marker === "after-edit") resolve();
        }
      });
    });
    viewer.provider.setAwarenessField("marker", "after-edit");
    await viewerSentAfterEdit;
    expect(editor.document.getMap("pins").has(viewerPinId)).toBe(false);

    // 편집자의 변경은 보는 사람에게 간다.
    const editorPinId = addPin(editor.document, "편집자가 넣은 핀");
    await vi.waitFor(() => {
      expect(viewer.document.getMap("pins").has(editorPinId)).toBe(true);
    });

    // 연결을 끊으면 저장한다. 저장본에는 편집자의 핀만 있다.
    await untilServerApplied(editor.provider);
    editor.provider.destroy();
    viewer.provider.destroy();
    await vi.waitFor(async () => {
      expect(await storedDocument(name)).not.toBeNull();
    });
    const stored = await storedDocument(name);
    expect([...(stored?.getMap("pins").keys() ?? [])]).toEqual([editorPinId]);
  });
});

describe("저장", () => {
  it("2초 쉬면 저장하고, 계속 고쳐도 10초마다 저장하게 설정한다", async () => {
    const { server } = await startServer();

    expect(server.configuration.debounce).toBe(STORE_DEBOUNCE_MS);
    expect(server.configuration.maxDebounce).toBe(STORE_MAX_DEBOUNCE_MS);
    expect(STORE_DEBOUNCE_MS).toBe(2_000);
    expect(STORE_MAX_DEBOUNCE_MS).toBe(10_000);
  });

  it("연결이 열린 채로도 변경이 멈추면 저장한다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const client = connect(url, name, await token({ tripId }));
    await client.synced;

    const pinId = addPin(client.document, "해운대");

    await vi.waitFor(
      async () => {
        const stored = await storedDocument(name);
        expect(stored?.getMap("pins").has(pinId)).toBe(true);
      },
      { timeout: STORE_DEBOUNCE_MS + 5_000, interval: 200 },
    );
  }, 15_000);

  it("저장한 뒤 서버를 다시 띄워도 문서가 돌아온다", async () => {
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const first = await startServer();
    const writer = connect(first.url, name, await token({ tripId }));
    await writer.synced;
    const pinIds = [
      addPin(writer.document, "광안리"),
      addPin(writer.document, "감천문화마을"),
    ];
    await untilServerApplied(writer.provider);
    writer.provider.destroy();
    await vi.waitFor(async () => {
      expect(await storedDocument(name)).not.toBeNull();
    });
    await first.server.destroy();

    const second = await startServer();
    const reader = connect(second.url, name, await token({ tripId }));
    await reader.synced;

    const pins = reader.document.getMap<Y.Map<unknown>>("pins");
    expect([...pins.keys()].sort()).toEqual([...pinIds].sort());
    expect(pins.get(pinIds[0] ?? "")?.get("name")).toBe("광안리");
  });

  it("여행 문서를 저장할 때 핀 수를 trip_summary에 덮어쓴다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    await insertTrip(tripId);
    expect(await tripSummary(tripId)).toBeNull();

    // 핀 3개를 넣고 연결을 끊으면 저장한다.
    const first = connect(url, name, await token({ tripId }));
    await first.synced;
    const pinIds = ["해운대", "광안리", "남포동"].map((pin) =>
      addPin(first.document, pin),
    );
    await untilServerApplied(first.provider);
    first.provider.destroy();
    await vi.waitFor(async () => {
      expect((await tripSummary(tripId))?.pin_count).toBe(3);
    });
    const firstSavedAt = (await tripSummary(tripId))?.updated_at;

    // 다시 들어와 하나를 지우면 2로 덮어쓴다.
    const second = connect(url, name, await token({ tripId }));
    await second.synced;
    second.document.getMap("pins").delete(pinIds[0] ?? "");
    await untilServerApplied(second.provider);
    second.provider.destroy();
    await vi.waitFor(async () => {
      expect((await tripSummary(tripId))?.pin_count).toBe(2);
    });
    const summary = await tripSummary(tripId);
    expect(summary?.updated_at.getTime()).toBeGreaterThanOrEqual(
      firstSavedAt?.getTime() ?? Infinity,
    );
    const stored = await storedDocument(name);
    expect(stored?.getMap("pins").size).toBe(2);
  });

  it("여행 행이 없으면 요약 없이 저장본만 쓴다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);

    const client = connect(url, name, await token({ tripId }));
    await client.synced;
    addPin(client.document, "서면");
    await untilServerApplied(client.provider);
    client.provider.destroy();

    await vi.waitFor(async () => {
      expect((await storedDocument(name))?.getMap("pins").size).toBe(1);
    });
    expect(await tripSummary(tripId)).toBeNull();
  });
});
