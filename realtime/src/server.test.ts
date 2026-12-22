import {
  HocuspocusProvider,
  HocuspocusProviderWebsocket,
} from "@hocuspocus/provider";
import type { Server } from "@hocuspocus/server";
import {
  PostgreSqlContainer,
  type StartedPostgreSqlContainer,
} from "@testcontainers/postgresql";
import { SignJWT } from "jose";
import * as encoding from "lib0/encoding";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { connect as connectTcp } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { Pool } from "pg";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import {
  ACCESS_CHANNEL,
  AccessWatcher,
  type ParticipantAccess,
  PostgresAccess,
} from "./access.js";
import type { PostgresConfig } from "./config.js";
import {
  DEFAULT_LIMITS,
  LIMIT_CLOSE_CODE,
  MAX_ADDRESS_BYTES,
  type RealtimeLimits,
} from "./limits.js";
import {
  createRealtimeServer,
  DEFAULT_TIMING,
  handleAccessNotice,
  PARTICIPANTS_CHANGED,
  REALTIME_PATH,
  type RealtimeContext,
  REJECT_REASON,
  type StoreTiming,
} from "./server.js";
import {
  createPool,
  type DocumentStorage,
  PostgresStorage,
} from "./storage.js";
import {
  pageDocumentName,
  type Role,
  TOKEN_ISSUER,
  tripDocumentName,
} from "./token.js";

// 실제 서버와 DB를 쓰므로 느린 CI에서도 넉넉히 기다린다. eventually()의 제한(10초)보다 길게 둔다.
vi.setConfig({ testTimeout: 20_000 });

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
const sockets: HocuspocusProviderWebsocket[] = [];

afterEach(async () => {
  providers.splice(0).forEach((provider) => {
    provider.destroy();
  });
  sockets.splice(0).forEach((socket) => {
    socket.destroy();
  });
  await Promise.all(servers.splice(0).map((server) => server.destroy()));
});

/** 저장·다시 하기 간격을 줄인 설정. 실패를 흉내 내는 테스트에서 쓴다. */
const FAST = {
  debounceMs: 50,
  maxDebounceMs: 200,
  retryInitialMs: 20,
  retryMaxMs: 100,
} satisfies Partial<StoreTiming>;

/** 메모리에 두는 가짜 저장소. DB 실패를 흉내 내고 호출 횟수를 센다. */
class MemoryStorage implements DocumentStorage {
  readonly saved = new Map<string, Uint8Array>();
  /** 실패한 것까지 센 저장 시도 횟수 */
  storeCalls = 0;
  /** 성공한 저장 횟수 */
  storedCount = 0;
  /** 실패한 것까지 센 읽기 횟수 */
  loadCalls = 0;
  /** 읽기는 이 약속이 풀릴 때까지 기다린다 */
  loadGate: Promise<void> = Promise.resolve();
  /** 앞으로 실패할 읽기 횟수 */
  failLoads = 0;
  /** 읽기가 실패할 때 던지는 값 */
  loadFailure: unknown = new Error("읽기 실패 흉내");
  /** true인 동안 저장이 실패한다 */
  failStores = false;

  check(): Promise<void> {
    return Promise.resolve();
  }

  async load(name: string): Promise<Uint8Array | null> {
    this.loadCalls += 1;
    await this.loadGate;
    if (this.failLoads > 0) {
      this.failLoads -= 1;
      throw this.loadFailure;
    }
    return this.saved.get(name) ?? null;
  }

  store(name: string, state: Uint8Array): Promise<void> {
    this.storeCalls += 1;
    if (this.failStores) {
      return Promise.reject(new Error("저장 실패 흉내"));
    }
    this.saved.set(name, state);
    this.storedCount += 1;
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  document(name: string): Y.Doc | null {
    const state = this.saved.get(name);
    if (state === undefined) return null;
    const document = new Y.Doc();
    Y.applyUpdate(document, state);
    return document;
  }
}

/** 누구든 여행에 있다고 답하는 가짜. 참여자 확인과 관계없는 테스트가 쓴다. */
const ALLOW_ALL: ParticipantAccess = {
  isActive: () => Promise.resolve(true),
};

interface StartOptions {
  /** 주지 않으면 테스트 컨테이너의 PostgreSQL에 쓴다. */
  storage?: DocumentStorage;
  /** 주지 않으면 모두 들인다. */
  access?: ParticipantAccess;
  timing?: Partial<StoreTiming>;
  /** 주지 않은 상한은 운영과 같은 기본값이다. */
  limits?: Partial<RealtimeLimits>;
  beforeClose?: () => Promise<void>;
  /** false면 로그를 남긴다. 로그를 보는 테스트가 쓴다. */
  quiet?: boolean;
}

/** 서버를 빈 포트에 띄운다. 끝낼 때 storage도 닫힌다. */
async function startServer({
  storage,
  access = ALLOW_ALL,
  timing,
  limits,
  beforeClose,
  quiet = true,
}: StartOptions = {}) {
  const server = createRealtimeServer(
    { port: 0, jwtSecret: SECRET },
    storage ?? new PostgresStorage(createPool(postgres), () => undefined),
    access,
    { quiet, stopOnSignals: false, timing, limits, beforeClose },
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

/** 공급자를 붙인다. socket을 주면 그 소켓 하나를 여러 문서가 나눠 쓴다. */
function connect(
  url: string,
  name: string,
  token: string,
  socket?: HocuspocusProviderWebsocket,
) {
  const document = new Y.Doc();
  const provider =
    socket === undefined
      ? new HocuspocusProvider({ url, name, document, token })
      : new HocuspocusProvider({
          websocketProvider: socket,
          name,
          document,
          token,
        });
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
  /** 서버가 보낸 상태 없는 메시지. 받은 차례대로 쌓는다 */
  const statelessMessages: string[] = [];
  provider.on("stateless", ({ payload }: { payload: string }) => {
    statelessMessages.push(payload);
  });
  /** 서버가 이 문서 연결을 닫았을 때 받은 이유 */
  const closed = new Promise<string>((resolve) => {
    provider.on("close", ({ event }: { event: { reason: string } }) => {
      resolve(event.reason);
    });
  });
  // 나눠 쓰는 소켓에는 직접 붙인다. 리스너를 단 뒤에 붙여야 인증 결과를 놓치지 않는다.
  if (socket !== undefined) provider.attach();
  return {
    document,
    provider,
    synced,
    authenticated,
    authenticationFailed,
    closed,
    statelessMessages,
  };
}

/** 느린 CI에서도 기다릴 수 있게 제한을 넉넉히 둔 vi.waitFor. */
function eventually<T>(check: () => T | Promise<T>): Promise<T> {
  return vi.waitFor(check, { timeout: 10_000, interval: 50 });
}

/** 다른 연결에서 이 표시가 담긴 접속 상태를 받을 때까지 기다린다. */
function awarenessMarker(provider: HocuspocusProvider, marker: string) {
  const awareness = provider.awareness;
  if (awareness === null) throw new Error("awareness가 없다");
  return new Promise<void>((resolve) => {
    awareness.on("change", () => {
      for (const state of awareness.getStates().values()) {
        if (state.marker === marker) resolve();
      }
    });
  });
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
  await eventually(() => {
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

  it("여행 문서도 그 여행의 핀 페이지도 아닌 이름은 거절한다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const validToken = await token({ tripId });

    for (const name of [
      `page:${randomUUID()}`,
      tripId,
      `trip:${tripId}:x`,
      pageDocumentName(tripId, "not-a-uuid"),
    ]) {
      const client = connect(url, name, validToken);
      expect(await client.authenticationFailed).toBe("permission-denied");
    }
  });

  it("토큰이 없으면 거절한다", async () => {
    const { url } = await startServer();
    const client = connect(url, tripDocumentName(randomUUID()), "");

    expect(await client.authenticationFailed).toBe("permission-denied");
  });

  it("소켓 하나를 나눠 써도 문서마다 따로 확인한다", async () => {
    const { server, url } = await startServer({ storage: new MemoryStorage() });
    const tripA = randomUUID();
    const tripB = randomUUID();
    const editA = await token({ tripId: tripA });
    const socket = new HocuspocusProviderWebsocket({ url });
    sockets.push(socket);

    const a = connect(url, tripDocumentName(tripA), editA, socket);
    expect(await a.authenticated).toBe("read-write");

    // A의 편집 토큰으로 같은 소켓에서 B 문서를 열 수 없다.
    const aOnB = connect(url, tripDocumentName(tripB), editA, socket);
    expect(await aOnB.authenticationFailed).toBe(
      REJECT_REASON.permissionDenied,
    );
    expect(server.hocuspocus.documents.has(tripDocumentName(tripB))).toBe(
      false,
    );

    // 같은 소켓의 B 보기 연결은 읽기 전용이다.
    const bView = connect(
      url,
      tripDocumentName(tripB),
      await token({ tripId: tripB, role: "VIEW" }),
      socket,
    );
    expect(await bView.authenticated).toBe("readonly");
    await Promise.all([a.synced, bView.synced]);
  });
});

/** 핀 페이지에 글 한 줄을 넣는다. BlockNote는 `document-store` 조각에 블록을 쓴다. */
function writePageText(document: Y.Doc, text: string) {
  document.transact(() => {
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText(text)]);
    const fragment = document.getXmlFragment("document-store");
    fragment.insert(fragment.length, [paragraph]);
  });
}

function pageText(document: Y.Doc): string {
  return document.getXmlFragment("document-store").toJSON();
}

describe("핀 페이지", () => {
  it("같은 여행의 두 사람이 한 핀 페이지를 함께 고치고, 페이지 이름으로 저장한다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    await insertTrip(tripId);
    const a = connect(url, name, await token({ tripId }));
    const b = connect(url, name, await token({ tripId }));
    expect(await a.authenticated).toBe("read-write");
    await Promise.all([a.synced, b.synced]);

    writePageText(a.document, "노을 시간 확인하기");
    writePageText(b.document, "돗자리 챙기기");
    await eventually(() => {
      expect(pageText(a.document)).toContain("돗자리 챙기기");
      expect(pageText(b.document)).toContain("노을 시간 확인하기");
    });
    expect(pageText(a.document)).toBe(pageText(b.document));

    await Promise.all([
      untilServerApplied(a.provider),
      untilServerApplied(b.provider),
    ]);
    a.provider.destroy();
    b.provider.destroy();
    await eventually(async () => {
      const stored = await storedDocument(name);
      expect(stored && pageText(stored)).toBe(pageText(a.document));
    });
    // 핀 페이지는 여행 요약을 쓰지 않는다.
    expect(await tripSummary(tripId)).toBeNull();
  });

  it("다른 여행의 토큰으로는 핀 페이지를 열 수 없다", async () => {
    const { server, url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());

    const client = connect(url, name, await token({ tripId: randomUUID() }));

    expect(await client.authenticationFailed).toBe(
      REJECT_REASON.permissionDenied,
    );
    expect(server.hocuspocus.getDocumentsCount()).toBe(0);
  });

  it("보기 권한이면 핀 페이지도 읽기 전용이다", async () => {
    const storage = new MemoryStorage();
    const { url } = await startServer({ storage, timing: FAST });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    const editor = connect(url, name, await token({ tripId }));
    const viewer = connect(url, name, await token({ tripId, role: "VIEW" }));
    expect(await viewer.authenticated).toBe("readonly");
    await Promise.all([editor.synced, viewer.synced]);

    writePageText(viewer.document, "보는 사람이 쓴 글");
    const viewerSentAfterEdit = awarenessMarker(editor.provider, "after-edit");
    viewer.provider.setAwarenessField("marker", "after-edit");
    await viewerSentAfterEdit;
    expect(pageText(editor.document)).toBe("");

    writePageText(editor.document, "편집자가 쓴 글");
    await eventually(() => {
      expect(pageText(viewer.document)).toContain("편집자가 쓴 글");
    });
    await untilServerApplied(editor.provider);
    editor.provider.destroy();
    viewer.provider.destroy();
    await eventually(() => {
      const stored = storage.document(name);
      expect(stored && pageText(stored)).toContain("편집자가 쓴 글");
    });
    expect(pageText(storage.document(name) ?? new Y.Doc())).not.toContain(
      "보는 사람",
    );
  });
});

describe("보기 권한", () => {
  it("보기 권한의 변경은 다른 사람에게 퍼지지 않고 저장되지도 않는다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    await insertTrip(tripId);
    const editor = connect(url, name, await token({ tripId, role: "EDIT" }));
    const viewer = connect(url, name, await token({ tripId, role: "VIEW" }));
    await Promise.all([editor.synced, viewer.synced]);
    expect(await viewer.authenticated).toBe("readonly");

    // 보는 사람이 자기 문서를 고친다. 서버는 이 변경을 받지 않는다.
    const viewerPinId = addPin(viewer.document, "보는 사람이 넣은 핀");
    // 같은 연결로 뒤따라 보낸 접속 상태가 편집자에게 오면 서버가 앞의 변경을 이미 처리한 것이다.
    const viewerSentAfterEdit = awarenessMarker(editor.provider, "after-edit");
    viewer.provider.setAwarenessField("marker", "after-edit");
    await viewerSentAfterEdit;
    expect(editor.document.getMap("pins").has(viewerPinId)).toBe(false);

    // 편집자의 변경은 보는 사람에게 간다.
    const editorPinId = addPin(editor.document, "편집자가 넣은 핀");
    await eventually(() => {
      expect(viewer.document.getMap("pins").has(editorPinId)).toBe(true);
    });

    // 연결을 끊으면 저장한다. 저장본에는 편집자의 핀만 있다.
    await untilServerApplied(editor.provider);
    editor.provider.destroy();
    viewer.provider.destroy();
    await eventually(async () => {
      expect(await storedDocument(name)).not.toBeNull();
    });
    const stored = await storedDocument(name);
    expect([...(stored?.getMap("pins").keys() ?? [])]).toEqual([editorPinId]);
  });

  it("보기 권한만 다녀가면 편집 토큰을 다시 보내도 저장하지 않는다", async () => {
    const storage = new MemoryStorage();
    const { server, url } = await startServer({ storage, timing: FAST });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const watcher = connect(url, name, await token({ tripId, role: "VIEW" }));
    const viewer = connect(url, name, await token({ tripId, role: "VIEW" }));
    await Promise.all([watcher.synced, viewer.synced]);
    expect(await viewer.authenticated).toBe("readonly");

    // 연결된 뒤 편집 토큰으로 바꿔 다시 보내도 권한이 오르지 않는다.
    // setConfiguration은 소켓을 새로 만들어 바꿔 끼우므로 토큰만 바꾼다.
    viewer.provider.configuration.token = await token({ tripId });
    await viewer.provider.sendToken();
    addPin(viewer.document, "보는 사람이 넣은 핀");
    const viewerSentAfterEdit = awarenessMarker(watcher.provider, "after-edit");
    viewer.provider.setAwarenessField("marker", "after-edit");
    await viewerSentAfterEdit;
    expect(watcher.document.getMap("pins").size).toBe(0);

    // 모두 나가 문서가 내려갈 때까지 한 번도 저장하지 않는다.
    watcher.provider.destroy();
    viewer.provider.destroy();
    await eventually(() => {
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
    });
    expect(storage.storeCalls).toBe(0);
  });
});

describe("저장", () => {
  it("2초 쉬면 저장하고, 계속 고쳐도 10초마다 저장하게 설정한다", async () => {
    const { server } = await startServer();

    expect(DEFAULT_TIMING.debounceMs).toBe(2_000);
    expect(DEFAULT_TIMING.maxDebounceMs).toBe(10_000);
    expect(server.configuration.debounce).toBe(DEFAULT_TIMING.debounceMs);
    expect(server.configuration.maxDebounce).toBe(DEFAULT_TIMING.maxDebounceMs);
  });

  it("쉬지 않고 계속 고쳐도 maxDebounce마다 저장한다", async () => {
    const storage = new MemoryStorage();
    // 쉬는 간격(300ms)보다 자주 고친다. maxDebounce가 없으면 고치는 동안 한 번도 저장하지 않는다.
    const { url } = await startServer({
      storage,
      timing: { debounceMs: 300, maxDebounceMs: 800 },
    });
    const tripId = randomUUID();
    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );
    await client.synced;

    const until = Date.now() + 2_000;
    while (Date.now() < until) {
      addPin(client.document, "계속 넣는 핀");
      await sleep(100);
    }

    expect(storage.storeCalls).toBeGreaterThanOrEqual(2);
  });

  it("연결이 열린 채로도 변경이 멈추면 저장한다", async () => {
    const { url } = await startServer();
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    await insertTrip(tripId);
    const client = connect(url, name, await token({ tripId }));
    await client.synced;

    const pinId = addPin(client.document, "해운대");

    await vi.waitFor(
      async () => {
        const stored = await storedDocument(name);
        expect(stored?.getMap("pins").has(pinId)).toBe(true);
      },
      { timeout: DEFAULT_TIMING.debounceMs + 5_000, interval: 200 },
    );
  });

  it("저장한 뒤 서버를 다시 띄워도 문서가 돌아온다", async () => {
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    await insertTrip(tripId);
    const first = await startServer();
    const writer = connect(first.url, name, await token({ tripId }));
    await writer.synced;
    const pinIds = [
      addPin(writer.document, "광안리"),
      addPin(writer.document, "감천문화마을"),
    ];
    await untilServerApplied(writer.provider);
    writer.provider.destroy();
    await eventually(async () => {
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
    await eventually(async () => {
      expect((await tripSummary(tripId))?.pin_count).toBe(3);
    });
    const firstSavedAt = (await tripSummary(tripId))?.updated_at;

    // 다시 들어와 하나를 지우면 2로 덮어쓴다. 화면처럼 지운 장소 기록(결정 0078)도 같은 트랜잭션에서 남긴다.
    // 기록은 세지 않는다.
    const second = connect(url, name, await token({ tripId }));
    await second.synced;
    const gone = pinIds[0] ?? "";
    second.document.transact(() => {
      second.document.getMap("pins").delete(gone);
      second.document
        .getMap("deletedPins")
        .set(gone, { by: "u1", at: 1, pin: { name: "해운대" } });
    });
    await untilServerApplied(second.provider);
    second.provider.destroy();
    await eventually(async () => {
      expect((await tripSummary(tripId))?.pin_count).toBe(2);
    });
    const summary = await tripSummary(tripId);
    expect(summary?.updated_at.getTime()).toBeGreaterThanOrEqual(
      firstSavedAt?.getTime() ?? Infinity,
    );
    const stored = await storedDocument(name);
    expect(stored?.getMap("pins").size).toBe(2);
    expect(stored?.getMap("deletedPins").toJSON()).toEqual({
      [gone]: { by: "u1", at: 1, pin: { name: "해운대" } },
    });
  });

  it("여행 행이 없으면(지운 여행) 저장하지 않고 다시 하지도 않는다", async () => {
    const { server, url } = await startServer({ timing: FAST });
    const tripId = randomUUID();
    const tripName = tripDocumentName(tripId);
    const pageName = pageDocumentName(tripId, randomUUID());

    const trip = connect(url, tripName, await token({ tripId }));
    const page = connect(url, pageName, await token({ tripId }));
    await Promise.all([trip.synced, page.synced]);
    addPin(trip.document, "서면");
    writePageText(page.document, "지운 여행의 페이지");
    await Promise.all([
      untilServerApplied(trip.provider),
      untilServerApplied(page.provider),
    ]);
    trip.provider.destroy();
    page.provider.destroy();

    // 저장이 끝없이 다시 하면 문서가 메모리에서 내려가지 않는다.
    await eventually(() => {
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
    });
    expect(await storedDocument(tripName)).toBeNull();
    expect(await storedDocument(pageName)).toBeNull();
    expect(await tripSummary(tripId)).toBeNull();
  });
});

describe("DB 실패", () => {
  it("저장이 실패하면 성공할 때까지 다시 하고, 그동안 문서를 내리지 않는다", async () => {
    const storage = new MemoryStorage();
    const { server, url } = await startServer({ storage, timing: FAST });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const writer = connect(url, name, await token({ tripId }));
    await writer.synced;

    // DB가 끊긴 채로 핀을 넣고 나간다.
    storage.failStores = true;
    const pinId = addPin(writer.document, "해운대");
    await untilServerApplied(writer.provider);
    writer.provider.destroy();
    await eventually(() => {
      expect(storage.storeCalls).toBeGreaterThanOrEqual(3);
    });
    expect(server.hocuspocus.getDocumentsCount()).toBe(1);

    // 보기 권한 사람이 들어왔다 나가도 문서를 내리지 않는다.
    const viewer = connect(url, name, await token({ tripId, role: "VIEW" }));
    await viewer.synced;
    expect(viewer.document.getMap("pins").has(pinId)).toBe(true);
    viewer.provider.destroy();
    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(0);
    });
    await sleep(200);
    expect(server.hocuspocus.getDocumentsCount()).toBe(1);

    // DB가 돌아오면 저장하고 내린다.
    storage.failStores = false;
    await eventually(() => {
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
    });
    expect(storage.document(name)?.getMap("pins").has(pinId)).toBe(true);
  });

  it("DB가 끊긴 동안 쌓인 저장은 돌아온 뒤 같은 내용을 거듭 쓰지 않는다", async () => {
    const storage = new MemoryStorage();
    const { url } = await startServer({ storage, timing: FAST });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const writer = connect(url, name, await token({ tripId }));
    await writer.synced;

    // 끊긴 동안 쉬어 가며 여러 번 고친다. 고칠 때마다 저장이 하나씩 쌓인다.
    storage.failStores = true;
    for (let i = 0; i < 5; i += 1) {
      addPin(writer.document, `핀 ${String(i)}`);
      await sleep(FAST.debounceMs * 3);
    }
    await untilServerApplied(writer.provider);

    storage.failStores = false;
    await eventually(() => {
      expect(storage.document(name)?.getMap("pins").size).toBe(5);
    });
    // 쌓인 저장이 모두 돌 때까지 기다린다.
    await sleep(500);
    expect(storage.storedCount).toBe(1);
  });

  it("서버를 끝낼 때는 저장이 실패해도 기다리지 않고 끝낸다", async () => {
    // Hocuspocus가 끝내는 중의 저장 실패를 console.error로 남긴다. 테스트 출력에서는 감춘다.
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    onTestFinished(() => {
      consoleError.mockRestore();
    });
    const storage = new MemoryStorage();
    const { server, url } = await startServer({
      storage,
      timing: { ...FAST, retryInitialMs: 30_000, retryMaxMs: 30_000 },
    });
    const tripId = randomUUID();
    const writer = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );
    await writer.synced;
    storage.failStores = true;
    // 쉬어 가며 여러 번 고쳐 저장을 쌓는다. 첫 저장은 30초 기다리는 중이다.
    for (let i = 0; i < 4; i += 1) {
      addPin(writer.document, `핀 ${String(i)}`);
      await sleep(FAST.debounceMs * 3);
    }
    await untilServerApplied(writer.provider);
    await eventually(() => {
      expect(storage.storeCalls).toBe(1);
    });

    // 30초 기다리는 중이어도 곧 끝난다. 쌓인 저장마다 다시 하지 않고 한 번만 더 해 본다.
    const startedAt = Date.now();
    await server.destroy();
    expect(Date.now() - startedAt).toBeLessThan(3_000);
    expect(storage.storeCalls).toBe(2);
  });

  it("문서를 읽다 잠깐 실패하면 다시 읽어 연결한다", async () => {
    const storage = new MemoryStorage();
    storage.failLoads = 2;
    const { url } = await startServer({ storage, timing: FAST });
    const tripId = randomUUID();

    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );

    await client.synced;
    expect(storage.failLoads).toBe(0);
  });

  it("문서를 끝내 읽지 못하면 document-unavailable로 거절한다", async () => {
    const storage = new MemoryStorage();
    storage.failLoads = Number.POSITIVE_INFINITY;
    const { server, url } = await startServer({
      storage,
      timing: { ...FAST, loadAttempts: 2 },
    });
    const tripId = randomUUID();

    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );

    expect(await client.authenticationFailed).toBe(
      REJECT_REASON.documentUnavailable,
    );
    expect(server.hocuspocus.getDocumentsCount()).toBe(0);
  });
});

// 화면은 permission-denied면 토큰을 버리고 다시 받는다. 그 밖의 이유는 일시 장애로 보고 토큰을 지킨다.
// Hocuspocus는 reason 없는 오류를 permission-denied로 보내므로, 토큰과 관계없는 실패가 그리로 새지 않는지 본다.
describe("토큰과 관계없는 실패의 거절 이유", () => {
  /** 거절 이유, 또는 서버가 잘못 받아 줘서 동기화까지 됐으면 "synced". 제한 시간까지 기다리지 않고 바로 실패하게 한다. */
  function outcome(client: ReturnType<typeof connect>): Promise<string> {
    return Promise.race([
      client.authenticationFailed,
      client.synced.then(() => "synced"),
    ]);
  }

  it.each([
    {
      case: "아무 뜻 없는 바이트면",
      corrupt: () => new Uint8Array([255, 255, 255, 255, 255]),
    },
    {
      // Yjs는 핀을 넣은 뒤 지우기 정보를 읽다가 던진다. 문서가 반쯤 적용된 채 남는 경우다.
      case: "끝이 잘렸으면",
      corrupt: () => {
        const document = new Y.Doc();
        addPin(document, "잘린 저장본의 핀");
        return Y.encodeStateAsUpdate(document).slice(0, -1);
      },
    },
  ])(
    "저장본이 $case document-unavailable로 거절하고 저장본을 덮어쓰지 않는다",
    async ({ corrupt }) => {
      const state = corrupt();
      expect(() => {
        Y.applyUpdate(new Y.Doc(), state);
      }).toThrow();
      const storage = new MemoryStorage();
      const tripId = randomUUID();
      const name = tripDocumentName(tripId);
      storage.saved.set(name, state);
      let releaseLoad: () => void = () => undefined;
      storage.loadGate = new Promise((resolve) => {
        releaseLoad = resolve;
      });
      const { server, url } = await startServer({ storage, timing: FAST });
      const validToken = await token({ tripId });

      // 두 사람이 같은 문서를 동시에 연다. 둘 다 문서를 읽는 중에 들어오게 읽기를 붙잡아 둔다.
      // 서버는 문서를 열기 전에 authenticated를 보낸다. 그래서 둘 다 그것을 받은 뒤 읽기를 풀어 준다.
      const clients = [
        connect(url, name, validToken),
        connect(url, name, validToken),
      ];
      await Promise.all(
        clients.map((client) =>
          Promise.race([client.authenticated, client.authenticationFailed]),
        ),
      );
      releaseLoad();

      expect(await Promise.all(clients.map(outcome))).toEqual([
        REJECT_REASON.documentUnavailable,
        REJECT_REASON.documentUnavailable,
      ]);
      expect(storage.loadCalls).toBe(1);
      // 저장 간격보다 오래 기다려도 반쯤 적용된 문서를 들고 있거나 저장하지 않는다.
      await sleep(FAST.maxDebounceMs * 2);
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
      expect(storage.storeCalls).toBe(0);
      expect(storage.saved.get(name)).toBe(state);
    },
  );

  it.each([
    {
      case: "permission-denied를 reason으로 단 오류로",
      failure: Object.assign(new Error("reason을 단 오류"), {
        reason: REJECT_REASON.permissionDenied,
      }),
    },
    { case: "undefined로", failure: undefined },
    { case: "문자열로", failure: "읽기 실패" },
    {
      case: "문자열로 바꿀 수 없는 값으로",
      failure: Object.create(null) as unknown,
    },
  ])(
    "읽기가 $case 실패해도 document-unavailable로 거절한다",
    async ({ failure }) => {
      const storage = new MemoryStorage();
      storage.failLoads = Number.POSITIVE_INFINITY;
      storage.loadFailure = failure;
      const { url } = await startServer({
        storage,
        timing: { ...FAST, loadAttempts: 2 },
      });
      const tripId = randomUUID();

      const client = connect(
        url,
        tripDocumentName(tripId),
        await token({ tripId }),
      );

      expect(await outcome(client)).toBe(REJECT_REASON.documentUnavailable);
    },
  );
});

async function insertParticipant(
  tripId: string,
  { color, removed = false }: { color: string; removed?: boolean },
): Promise<string> {
  const participantId = randomUUID();
  await db.query(
    `insert into participant (id, trip_id, nickname, color, removed_at)
     values ($1, $2, '참여자', $3, case when $4::boolean then now() end)`,
    [participantId, tripId, color, removed],
  );
  return participantId;
}

async function removeParticipant(participantId: string): Promise<void> {
  await db.query("update participant set removed_at = now() where id = $1", [
    participantId,
  ]);
}

async function notifyAccess(payload: string): Promise<void> {
  await db.query("select pg_notify($1, $2)", [ACCESS_CHANNEL, payload]);
}

/** 실제 participant 행으로 확인하고, 접근 알림을 듣는 서버. index.ts와 같게 잇는다. */
async function startWatchedServer(
  watcherOptions: ConstructorParameters<typeof AccessWatcher>[2] = {},
) {
  const access = new PostgresAccess(db);
  let recheck: (tripId: string | null) => void = () => undefined;
  const watcher = new AccessWatcher(
    postgres,
    (tripId) => {
      recheck(tripId);
    },
    { quiet: true, ...watcherOptions },
  );
  const started = await startServer({
    access,
    timing: FAST,
    beforeClose: () => watcher.close(),
  });
  recheck = (tripId) => {
    void handleAccessNotice(
      started.server.hocuspocus,
      access,
      tripId,
      () => undefined,
    );
  };
  await watcher.start();
  return { ...started, access, watcher };
}

describe("내보내기와 여행 지우기 (결정 0036)", () => {
  it("내보낸 참여자와 행이 없는 참여자는 서명이 맞아도 거절한다", async () => {
    const { server, url } = await startServer({
      access: new PostgresAccess(db),
    });
    const tripId = randomUUID();
    await insertTrip(tripId);
    const removed = await insertParticipant(tripId, {
      color: "#DB2777",
      removed: true,
    });
    const active = await insertParticipant(tripId, { color: "#047857" });
    const otherTrip = randomUUID();
    await insertTrip(otherTrip);

    for (const participantId of [removed, randomUUID()]) {
      const client = connect(
        url,
        tripDocumentName(tripId),
        await token({ tripId, participantId }),
      );
      expect(await client.authenticationFailed).toBe(
        REJECT_REASON.permissionDenied,
      );
    }
    // 다른 여행의 참여자 행으로 이 여행 토큰을 만들어도 들이지 않는다.
    const wrongTrip = connect(
      url,
      tripDocumentName(otherTrip),
      await token({ tripId: otherTrip, participantId: active }),
    );
    expect(await wrongTrip.authenticationFailed).toBe(
      REJECT_REASON.permissionDenied,
    );
    expect(server.hocuspocus.getDocumentsCount()).toBe(0);

    const ok = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, participantId: active }),
    );
    expect(await ok.authenticated).toBe("read-write");
    await ok.synced;
  });

  it("참여자를 확인하다 DB가 실패하면 document-unavailable로 거절한다", async () => {
    const { server, url } = await startServer({
      storage: new MemoryStorage(),
      access: { isActive: () => Promise.reject(new Error("DB 끊김 흉내")) },
    });
    const tripId = randomUUID();

    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId }),
    );

    expect(await client.authenticationFailed).toBe(
      REJECT_REASON.documentUnavailable,
    );
    expect(server.hocuspocus.getDocumentsCount()).toBe(0);
  });

  it("붙은 뒤 다시 볼 때 빠졌으면 permission-denied, 확인하지 못하면 document-unavailable로 닫는다", async () => {
    for (const [second, reason] of [
      [() => Promise.resolve(false), REJECT_REASON.permissionDenied],
      [
        () => Promise.reject(new Error("DB 끊김 흉내")),
        REJECT_REASON.documentUnavailable,
      ],
    ] as const) {
      let calls = 0;
      const { url } = await startServer({
        storage: new MemoryStorage(),
        access: {
          isActive: () => {
            calls += 1;
            return calls === 1 ? Promise.resolve(true) : second();
          },
        },
      });
      const tripId = randomUUID();
      const client = connect(
        url,
        tripDocumentName(tripId),
        await token({ tripId }),
      );
      expect(await client.closed).toBe(reason);
    }
  });

  it("여행을 지우는 중에 저장하면 trip 잠금을 기다렸다가 저장하지 않는다", async () => {
    const storage = new PostgresStorage(createPool(postgres), () => undefined);
    const tripId = randomUUID();
    await insertTrip(tripId);
    const name = tripDocumentName(tripId);
    const summary = { tripId, pinCount: 1 };
    await storage.store(name, Y.encodeStateAsUpdate(new Y.Doc()), summary);

    // 지우기가 trip을 잠근 채 커밋하지 않은 사이에 저장한다.
    const deleting = await db.connect();
    try {
      await deleting.query("begin");
      await deleting.query("delete from trip where id = $1::uuid", [tripId]);
      const doc = new Y.Doc();
      doc.getMap("pins").set("p", 1);
      const storing = storage.store(name, Y.encodeStateAsUpdate(doc), summary);
      await sleep(200);
      await deleting.query("commit");
      await storing;
    } finally {
      deleting.release();
      await storage.close();
    }
    const left = await db.query(
      "select count(*)::int as n from yjs_document where name = $1",
      [name],
    );
    expect(left.rows[0]).toEqual({ n: 0 });
  });

  it("내보내고 알리면 그 사람의 여행·핀 페이지 연결만 닫고, 다시 들어오면 거절한다", async () => {
    const { server, url } = await startWatchedServer();
    const tripId = randomUUID();
    await insertTrip(tripId);
    const kicked = await insertParticipant(tripId, { color: "#DB2777" });
    const staying = await insertParticipant(tripId, { color: "#047857" });
    const tripName = tripDocumentName(tripId);
    const pageName = pageDocumentName(tripId, randomUUID());
    const kickedToken = await token({ tripId, participantId: kicked });

    const kickedTrip = connect(url, tripName, kickedToken);
    const kickedPage = connect(url, pageName, kickedToken);
    const stayingTrip = connect(
      url,
      tripName,
      await token({ tripId, participantId: staying }),
    );
    await Promise.all([
      kickedTrip.synced,
      kickedPage.synced,
      stayingTrip.synced,
    ]);

    await removeParticipant(kicked);
    await notifyAccess(`${tripId}:${kicked}`);

    expect(await kickedTrip.closed).toBe(REJECT_REASON.permissionDenied);
    expect(await kickedPage.closed).toBe(REJECT_REASON.permissionDenied);
    await eventually(() => {
      expect(
        server.hocuspocus.documents.get(tripName)?.getConnectionsCount(),
      ).toBe(1);
    });
    // 남은 사람은 계속 고친다.
    const pinId = addPin(stayingTrip.document, "광안리");
    await untilServerApplied(stayingTrip.provider);
    expect(
      server.hocuspocus.documents.get(tripName)?.getMap("pins").has(pinId),
    ).toBe(true);

    // 화면은 닫히면 다시 인증한다. 그때 거절된다.
    const again = connect(url, tripName, kickedToken);
    expect(await again.authenticationFailed).toBe(
      REJECT_REASON.permissionDenied,
    );
  });

  it("내보내거나 나가고 알리면 남은 사람의 여행 문서에만 참여자 목록이 바뀌었다고 알린다 (결정 0091)", async () => {
    const { url } = await startWatchedServer();
    const tripId = randomUUID();
    const otherTripId = randomUUID();
    await insertTrip(tripId);
    await insertTrip(otherTripId);
    const leaving = await insertParticipant(tripId, { color: "#DB2777" });
    const staying = await insertParticipant(tripId, { color: "#047857" });
    const watching = await insertParticipant(tripId, { color: "#B45309" });
    const elsewhere = await insertParticipant(otherTripId, {
      color: "#DB2777",
    });
    const stayingToken = await token({ tripId, participantId: staying });
    const leavingTrip = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, participantId: leaving }),
    );
    const stayingTrip = connect(url, tripDocumentName(tripId), stayingToken);
    // 보기 권한 연결도 참여자 목록을 보여 준다. 같이 받는다.
    const watchingTrip = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, participantId: watching, role: "VIEW" }),
    );
    const stayingPage = connect(
      url,
      pageDocumentName(tripId, randomUUID()),
      stayingToken,
    );
    const otherTrip = connect(
      url,
      tripDocumentName(otherTripId),
      await token({ tripId: otherTripId, participantId: elsewhere }),
    );
    await Promise.all([
      leavingTrip.synced,
      stayingTrip.synced,
      watchingTrip.synced,
      stayingPage.synced,
      otherTrip.synced,
    ]);

    await removeParticipant(leaving);
    await notifyAccess(`${tripId}:${leaving}`);

    expect(await leavingTrip.closed).toBe(REJECT_REASON.permissionDenied);
    await eventually(() => {
      expect(stayingTrip.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
      expect(watchingTrip.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
    });
    // 닫은 연결, 핀 페이지, 다른 여행에는 보내지 않는다. 보냈다면 닿았을 만큼 기다린다.
    await sleep(300);
    expect(leavingTrip.statelessMessages).toEqual([]);
    expect(stayingPage.statelessMessages).toEqual([]);
    expect(otherTrip.statelessMessages).toEqual([]);
  });

  it("권한을 올렸다고 알리면 그 사람의 연결은 닫지 않고 모두에게 참여자 목록이 바뀌었다고 알린다 (결정 0103)", async () => {
    const { server, url } = await startWatchedServer();
    const tripId = randomUUID();
    await insertTrip(tripId);
    const raised = await insertParticipant(tripId, { color: "#DB2777" });
    const other = await insertParticipant(tripId, { color: "#047857" });
    await db.query("update participant set role = 'VIEW' where id = $1", [
      raised,
    ]);
    const name = tripDocumentName(tripId);
    // 보기 링크로 받은 토큰이 열어 둔 연결이다. 편집 링크로 다시 들어온 기기는 따로 연결한다.
    const raisedTrip = connect(
      url,
      name,
      await token({ tripId, participantId: raised, role: "VIEW" }),
    );
    const otherTrip = connect(
      url,
      name,
      await token({ tripId, participantId: other }),
    );
    await Promise.all([raisedTrip.synced, otherTrip.synced]);

    await db.query("update participant set role = 'EDIT' where id = $1", [
      raised,
    ]);
    await notifyAccess(`${tripId}:${raised}`);

    await eventually(() => {
      expect(otherTrip.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
      expect(raisedTrip.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
    });
    expect(server.hocuspocus.documents.get(name)?.getConnectionsCount()).toBe(
      2,
    );
  });

  it("누가 탭을 닫거나 연결이 끊기기만 하면 알리지 않는다 (결정 0091)", async () => {
    const { server, url } = await startWatchedServer();
    const tripId = randomUUID();
    await insertTrip(tripId);
    const a = await insertParticipant(tripId, { color: "#DB2777" });
    const b = await insertParticipant(tripId, { color: "#047857" });
    const name = tripDocumentName(tripId);
    const staying = connect(
      url,
      name,
      await token({ tripId, participantId: a }),
    );
    const closing = connect(
      url,
      name,
      await token({ tripId, participantId: b }),
    );
    await Promise.all([staying.synced, closing.synced]);

    closing.provider.destroy();
    await eventually(() => {
      expect(server.hocuspocus.documents.get(name)?.getConnectionsCount()).toBe(
        1,
      );
    });
    // 끊긴 것으로는 보내지 않는다. 그 뒤에 온 알림이 처음이자 하나뿐인 메시지다.
    await notifyAccess(`${tripId}:${b}`);
    await eventually(() => {
      expect(staying.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
    });
  });

  it("여행을 지우고 알리면 모든 연결을 닫고 저장본을 남기지 않는다", async () => {
    const { server, url } = await startWatchedServer();
    const tripId = randomUUID();
    await insertTrip(tripId);
    const a = await insertParticipant(tripId, { color: "#DB2777" });
    const b = await insertParticipant(tripId, { color: "#047857" });
    const tripName = tripDocumentName(tripId);
    const pageName = pageDocumentName(tripId, randomUUID());
    const first = connect(
      url,
      tripName,
      await token({ tripId, participantId: a }),
    );
    const second = connect(
      url,
      pageName,
      await token({ tripId, participantId: b }),
    );
    await Promise.all([first.synced, second.synced]);
    addPin(first.document, "해운대");
    writePageText(second.document, "지울 여행");
    await Promise.all([
      untilServerApplied(first.provider),
      untilServerApplied(second.provider),
    ]);
    await eventually(async () => {
      expect(await storedDocument(tripName)).not.toBeNull();
    });

    await db.query("delete from trip where id = $1", [tripId]);
    await notifyAccess(tripId);

    expect(await first.closed).toBe(REJECT_REASON.permissionDenied);
    expect(await second.closed).toBe(REJECT_REASON.permissionDenied);
    // 늦은 저장이 외래 키에 막혀도 다시 하지 않고 문서를 내린다.
    await eventually(() => {
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
    });
    expect(await storedDocument(tripName)).toBeNull();
    expect(await storedDocument(pageName)).toBeNull();
  });

  it("알림 연결이 끊겼다 다시 붙으면 놓친 내보내기를 찾아 닫고, 남은 여행 문서마다 알린다", async () => {
    const { url, watcher } = await startWatchedServer({
      retryInitialMs: 50,
      retryMaxMs: 100,
    });
    const tripId = randomUUID();
    const otherTripId = randomUUID();
    await insertTrip(tripId);
    await insertTrip(otherTripId);
    const kicked = await insertParticipant(tripId, { color: "#DB2777" });
    const staying = await insertParticipant(tripId, { color: "#047857" });
    const elsewhere = await insertParticipant(otherTripId, {
      color: "#047857",
    });
    const client = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, participantId: kicked }),
    );
    const stayingClient = connect(
      url,
      tripDocumentName(tripId),
      await token({ tripId, participantId: staying }),
    );
    const otherClient = connect(
      url,
      tripDocumentName(otherTripId),
      await token({ tripId: otherTripId, participantId: elsewhere }),
    );
    await Promise.all([
      client.synced,
      stayingClient.synced,
      otherClient.synced,
    ]);

    // 알림 없이 내보내고(끊긴 사이 놓친 알림) LISTEN 연결을 끊는다.
    await removeParticipant(kicked);
    const pid = watcher.backendPid;
    expect(pid).not.toBeNull();
    await db.query("select pg_terminate_backend($1)", [pid]);

    expect(await client.closed).toBe(REJECT_REASON.permissionDenied);
    await eventually(() => {
      expect(watcher.backendPid).not.toBeNull();
      expect(watcher.backendPid).not.toBe(pid);
    });
    // 어느 여행에서 놓쳤는지 모르니 열린 여행 문서마다 알린다.
    await eventually(() => {
      expect(stayingClient.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
      expect(otherClient.statelessMessages).toEqual([PARTICIPANTS_CHANGED]);
    });
    expect(client.statelessMessages).toEqual([]);
  });
});

/** WebSocket 업그레이드를 요청하고 응답의 상태 코드를 받는다. 받아들여진 소켓도 바로 끊는다. */
function upgradeStatus(
  port: number,
  headers: Record<string, string> = {},
): Promise<number> {
  return new Promise((resolve, reject) => {
    const socket = connectTcp(port, "127.0.0.1", () => {
      const lines = Object.entries({
        Host: "trip.example.com",
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Version": "13",
        "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==",
        ...headers,
      }).map(([name, value]) => `${name}: ${value}`);
      socket.write(["GET /realtime HTTP/1.1", ...lines, "", ""].join("\r\n"));
    });
    socket.on("error", reject);
    socket.once("data", (data) => {
      resolve(Number(data.toString("latin1").split(" ")[1]));
      socket.destroy();
    });
  });
}

/** 공급자를 거치지 않고 바이트를 그대로 보내는 소켓. 일부러 망가뜨린 화면을 흉내 낸다. */
async function rawSocket(url: string) {
  const socket = new WebSocket(url);
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener("close", ({ code, reason }) => {
      resolve({ code, reason });
    });
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => {
      resolve();
    });
    socket.addEventListener("error", () => {
      reject(new Error("소켓을 열지 못했다"));
    });
  });
  onTestFinished(() => {
    socket.close();
  });
  return { socket, closed };
}

/** 보내기만 하고 서버의 답을 읽지 않는 소켓. WebSocket은 늘 읽어서 TCP로 흉내 낸다. */
async function silentSocket(port: number) {
  const socket = connectTcp(port, "127.0.0.1");
  socket.on("error", () => undefined);
  onTestFinished(() => {
    socket.destroy();
  });
  socket.write(
    [
      "GET /realtime HTTP/1.1",
      "Host: localhost",
      "Connection: Upgrade",
      "Upgrade: websocket",
      "Sec-WebSocket-Version: 13",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      "",
      "",
    ].join("\r\n"),
  );
  await new Promise<void>((resolve) => {
    socket.once("data", () => {
      socket.pause();
      resolve();
    });
  });
  return {
    /** 마지막 조각인 이진 프레임 하나. 가림 값은 0이라 내용이 그대로 간다. */
    send(data: Uint8Array) {
      const header = Buffer.from([0x82, 0xfe, 0, 0, 0, 0, 0, 0]);
      header.writeUInt16BE(data.byteLength, 2);
      socket.write(Buffer.concat([header, data]));
    },
    /** `size`바이트라고 알리고 `sent`바이트만 보낸다. */
    sendUnfinished(size: number, sent: number) {
      const header = Buffer.alloc(14);
      header.writeUInt16BE(0x82ff, 0);
      header.writeBigUInt64BE(BigInt(size), 2);
      socket.write(Buffer.concat([header, Buffer.alloc(sent)]));
    },
    /** 이제부터 읽는다. `bytes`만큼 받으면 true, 그 전에 끊기면 false다. */
    readAtLeast(bytes: number) {
      return new Promise<boolean>((resolve) => {
        let received = 0;
        socket.on("data", (chunk) => {
          received += chunk.byteLength;
          if (received >= bytes) resolve(true);
        });
        socket.on("close", () => {
          resolve(false);
        });
        socket.resume();
      });
    },
  };
}

/** 글자 `bytes`개가 든 문서의 저장본 */
function bigDocument(bytes: number): Uint8Array {
  const document = new Y.Doc();
  document.getText("t").insert(0, "x".repeat(bytes));
  return Y.encodeStateAsUpdate(document);
}

/** 문서를 통째로 달라는 메시지(동기화 1단계) */
function readAllMessage(name: string) {
  return message(name, SYNC, (encoder) => {
    encoding.writeVarUint(encoder, 0);
    encoding.writeVarUint8Array(encoder, Y.encodeStateVector(new Y.Doc()));
  });
}

/** Hocuspocus 메시지. 주소, 종류, 내용 순서다. */
function message(
  address: string,
  type: number,
  write: (encoder: encoding.Encoder) => void = () => undefined,
): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder();
  encoding.writeVarString(encoder, address);
  encoding.writeVarUint(encoder, type);
  write(encoder);
  return new Uint8Array(encoding.toUint8Array(encoder));
}

const SYNC = 0;
const AWARENESS = 1;
const AUTH = 2;
const QUERY_AWARENESS = 3;
const PING = 9;

function authMessage(name: string, token: string) {
  return message(name, AUTH, (encoder) => {
    encoding.writeVarUint(encoder, 0);
    encoding.writeVarString(encoder, token);
  });
}

describe("Origin (결정 0051)", () => {
  it.each([
    { case: "같은 주소의 화면은 받는다", origin: "https://trip.example.com" },
    { case: "브라우저가 아니면(Origin 없음) 받는다", origin: undefined },
  ])("$case", async ({ origin }) => {
    const { server } = await startServer({ storage: new MemoryStorage() });

    expect(
      await upgradeStatus(
        server.address.port,
        origin === undefined ? {} : { Origin: origin },
      ),
    ).toBe(101);
  });

  it.each([
    "https://evil.example",
    "https://trip.example.com.evil.example",
    "https://trip.example.com:8443",
    "null",
    "trip.example.com",
  ])("다른 곳의 화면(%s)은 403으로 거절한다", async (origin) => {
    const { server } = await startServer({ storage: new MemoryStorage() });

    expect(await upgradeStatus(server.address.port, { Origin: origin })).toBe(
      403,
    );
  });
});

describe("상한 (결정 0051)", () => {
  it("소켓 수를 넘으면 503으로 거절하고, 하나가 닫히면 다시 받는다", async () => {
    const { server, url } = await startServer({
      storage: new MemoryStorage(),
      limits: { maxSockets: 2 },
    });
    const first = await rawSocket(url);
    await rawSocket(url);

    expect(await upgradeStatus(server.address.port)).toBe(503);

    first.socket.close();
    await first.closed;
    await eventually(async () => {
      expect(await upgradeStatus(server.address.port)).toBe(101);
    });
  });

  it("로그인 전에 많이 보내면 메시지가 다 오기 전에 끊는다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const { socket, closed } = await rawSocket(url);

    socket.send(new Uint8Array(DEFAULT_LIMITS.maxBytesBeforeLogin * 4));

    // 닫기 인사 없이 끊는다.
    expect((await closed).code).toBe(1006);
  });

  it("로그인한 뒤에도 메시지 하나가 상한을 넘으면 소켓을 닫는다", async () => {
    const { url } = await startServer({
      storage: new MemoryStorage(),
      limits: { maxMessageBytes: 1024 * 1024 },
    });
    const { socket, closed } = await rawSocket(url);
    const tripId = randomUUID();
    const authenticated = new Promise<void>((resolve) => {
      socket.addEventListener("message", () => {
        resolve();
      });
    });
    socket.send(authMessage(tripDocumentName(tripId), await token({ tripId })));
    await authenticated;

    socket.send(new Uint8Array(1024 * 1024 + 1));

    expect((await closed).code).toBe(1009);
  });

  it("큰 사진을 글에 붙여 넣은 것 같은 6MiB 변경도 끊기지 않고 퍼진다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    const writer = connect(url, name, await token({ tripId }));
    const reader = connect(url, name, await token({ tripId }));
    await Promise.all([writer.synced, reader.synced]);
    const disconnected = vi.fn();
    writer.provider.on("disconnect", disconnected);

    writer.document.getText("t").insert(0, "x".repeat(6 * 1024 * 1024));
    writer.document.getText("t").insert(0, "뒤에 쓴 글");

    await eventually(() => {
      expect(reader.document.getText("t").toJSON()).toMatch(/^뒤에 쓴 글x/);
    });
    expect(disconnected).not.toHaveBeenCalled();
  });

  it("끊긴 동안 6MiB를 고쳐도 다시 연결하면 맞춘다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    const socket = new HocuspocusProviderWebsocket({ url });
    sockets.push(socket);
    const writer = connect(url, name, await token({ tripId }), socket);
    const reader = connect(url, name, await token({ tripId }));
    await Promise.all([writer.synced, reader.synced]);

    const disconnected = new Promise<void>((resolve) => {
      socket.on("disconnect", () => {
        resolve();
      });
    });
    socket.disconnect();
    await disconnected;
    writer.document.getText("t").insert(0, "x".repeat(6 * 1024 * 1024));
    writer.document.getText("t").insert(0, "끊긴 동안 쓴 글");
    void socket.connect();

    await eventually(() => {
      expect(reader.document.getText("t").toJSON()).toMatch(
        /^끊긴 동안 쓴 글x/,
      );
      expect(writer.provider.hasUnsyncedChanges).toBe(false);
    });
  });

  it("문서 전체를 거듭 달라고 하면서 받지 않으면 답을 쌓지 않고 끊는다", async () => {
    const storage = new MemoryStorage();
    const { server } = await startServer({
      storage,
      limits: { maxBufferedBytes: 8 * 1024 * 1024 },
    });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    storage.saved.set(name, bigDocument(4 * 1024 * 1024));
    const silent = await silentSocket(server.address.port);
    silent.send(authMessage(name, await token({ tripId })));
    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(1);
    });

    // 세는 상한보다 적게 보낸다.
    for (let i = 0; i < 40; i += 1) {
      silent.send(readAllMessage(name));
    }

    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(0);
    });
  });

  it("큰 문서를 느리게 받는 화면은 끊지 않는다", async () => {
    const storage = new MemoryStorage();
    const { server } = await startServer({
      storage,
      limits: { maxBufferedBytes: 1024 * 1024 },
    });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    const bytes = 24 * 1024 * 1024;
    storage.saved.set(name, bigDocument(bytes));
    const slow = await silentSocket(server.address.port);
    slow.send(authMessage(name, await token({ tripId })));
    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(1);
    });

    slow.send(readAllMessage(name));
    // 쌓인 것을 보는 간격(1초)이 여러 번 지난다.
    await sleep(3_500);

    expect(server.hocuspocus.getConnectionsCount()).toBe(1);
    expect(await slow.readAtLeast(bytes)).toBe(true);
  });

  it("소켓마다는 상한 아래여도 쌓인 답의 합이 크면 끊는다", async () => {
    const storage = new MemoryStorage();
    const { server } = await startServer({
      storage,
      limits: {
        maxBufferedBytes: 64 * 1024 * 1024,
        maxTotalBufferedBytes: 24 * 1024 * 1024,
      },
    });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    storage.saved.set(name, bigDocument(4 * 1024 * 1024));
    const signed = await token({ tripId });

    for (let i = 0; i < 6; i += 1) {
      const silent = await silentSocket(server.address.port);
      silent.send(authMessage(name, signed));
      // 운영체제가 대신 들고 있는 양이 달라서 여러 번 달라고 한다.
      for (let n = 0; n < 5; n += 1) {
        silent.send(readAllMessage(name));
      }
    }

    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBeGreaterThan(0);
      expect(server.hocuspocus.getConnectionsCount()).toBeLessThanOrEqual(3);
    });
  });

  it("다 보내지 않은 큰 메시지의 합이 크면 끊는다", async () => {
    const { server } = await startServer({
      storage: new MemoryStorage(),
      limits: { maxTotalIncomingBytes: 7 * 1024 * 1024 },
    });
    const tripId = randomUUID();
    const name = pageDocumentName(tripId, randomUUID());
    const signed = await token({ tripId });

    const clients: Awaited<ReturnType<typeof silentSocket>>[] = [];
    for (let i = 0; i < 4; i += 1) {
      const client = await silentSocket(server.address.port);
      client.send(authMessage(name, signed));
      clients.push(client);
    }
    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(4);
    });
    for (const client of clients) {
      client.sendUnfinished(4 * 1024 * 1024, 3 * 1024 * 1024);
    }

    await eventually(() => {
      expect(server.hocuspocus.getConnectionsCount()).toBe(2);
    });
  });

  it("문서 전체나 접속 상태 전체를 너무 자주 달라고 하면 소켓을 닫는다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const { socket, closed } = await rawSocket(url);

    for (let i = 0; i < DEFAULT_LIMITS.reads.burst + 1; i += 1) {
      socket.send(message(tripDocumentName(randomUUID()), QUERY_AWARENESS));
    }

    expect((await closed).reason).toBe("too-many-reads");
  });

  it("메시지를 쏟아 내면 소켓을 닫는다", async () => {
    // 기본값(1,000개)은 Hocuspocus가 로그인 전에 쌓아 두는 수와 같다. 받는 동안 몫이 다시 차면 그쪽이 먼저 닫는다.
    // 우리 상한만 보도록 낮춘다.
    const messages = { burst: 100, perSecond: 1 };
    const { url } = await startServer({
      storage: new MemoryStorage(),
      limits: { messages },
    });
    const { socket, closed } = await rawSocket(url);

    for (let i = 0; i < messages.burst * 3; i += 1) {
      socket.send(message("x", PING));
    }

    expect(await closed).toEqual({
      code: LIMIT_CLOSE_CODE,
      reason: "too-many-messages",
    });
  });

  it("토큰을 거듭 보내면 소켓을 닫고, 그 뒤로는 DB에 묻지 않는다", async () => {
    const isActive = vi.fn(() => Promise.resolve(false));
    const { url } = await startServer({
      storage: new MemoryStorage(),
      access: { isActive },
    });
    const { socket, closed } = await rawSocket(url);
    const tripId = randomUUID();
    const signed = await token({ tripId });

    for (let i = 0; i < DEFAULT_LIMITS.tokens.burst * 3; i += 1) {
      socket.send(
        authMessage(`${tripDocumentName(tripId)}\0${String(i)}`, signed),
      );
    }

    expect((await closed).reason).toBe("too-many-tokens");
    expect(isActive.mock.calls.length).toBeLessThanOrEqual(
      DEFAULT_LIMITS.tokens.burst + 1,
    );
  });

  it("긴 문서 이름과 읽을 수 없는 메시지를 보내면 소켓을 닫는다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });

    const long = await rawSocket(url);
    long.socket.send(authMessage("x".repeat(MAX_ADDRESS_BYTES + 1), "t"));
    expect((await long.closed).reason).toBe("address-too-long");

    const broken = await rawSocket(url);
    broken.socket.send(new Uint8Array([200]));
    expect((await broken.closed).reason).toBe("malformed-message");
  });

  it("소켓 하나로 문서를 너무 많이 열면 소켓을 닫는다", async () => {
    const { server, url } = await startServer({
      storage: new MemoryStorage(),
      limits: { maxDocumentsPerSocket: 3 },
    });
    const { socket, closed } = await rawSocket(url);
    const tripId = randomUUID();
    const signed = await token({ tripId });

    for (let i = 0; i < 4; i += 1) {
      socket.send(authMessage(pageDocumentName(tripId, randomUUID()), signed));
    }

    expect((await closed).reason).toBe("too-many-documents");
    await eventually(() => {
      expect(server.hocuspocus.getDocumentsCount()).toBe(0);
    });
  });

  it("문서를 닫았다 여는 것은 열린 문서로 세지 않는다", async () => {
    const { url } = await startServer({
      storage: new MemoryStorage(),
      limits: { maxDocumentsPerSocket: 1 },
    });
    const tripId = randomUUID();
    const signed = await token({ tripId });
    const socket = new HocuspocusProviderWebsocket({ url });
    sockets.push(socket);

    for (let i = 0; i < 3; i += 1) {
      const page = connect(
        url,
        pageDocumentName(tripId, randomUUID()),
        signed,
        socket,
      );
      await page.synced;
      page.provider.destroy();
    }
  });

  it("너무 큰 접속 상태는 퍼뜨리지 않고 소켓을 닫는다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const signed = await token({ tripId, role: "VIEW" });
    const watcher = connect(url, name, signed);
    await watcher.synced;
    const { socket, closed } = await rawSocket(url);
    socket.send(authMessage(name, signed));

    const awareness = new Awareness(new Y.Doc());
    onTestFinished(() => {
      awareness.destroy();
    });
    awareness.setLocalState({
      marker: "x".repeat(DEFAULT_LIMITS.maxAwarenessBytes),
    });
    socket.send(
      message(name, AWARENESS, (encoder) => {
        encoding.writeVarUint8Array(
          encoder,
          encodeAwarenessUpdate(awareness, [awareness.clientID]),
        );
      }),
    );

    expect((await closed).reason).toBe("awareness-too-large");
    expect(
      watcher.provider.awareness?.getStates().has(awareness.clientID),
    ).toBe(false);
  });

  it("연결 하나가 접속 상태를 여럿 꾸며도 정한 수까지만 퍼진다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const signed = await token({ tripId });
    const watcher = connect(url, name, signed);
    await watcher.synced;
    const { socket } = await rawSocket(url);
    socket.send(authMessage(name, signed));

    // 메시지를 나눠 보내도 앞서 띄운 것까지 센다.
    const own: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const awareness = new Awareness(new Y.Doc());
      onTestFinished(() => {
        awareness.destroy();
      });
      const ids = Array.from({ length: 8 }, (_, n) => 1_000 + i * 8 + n);
      for (const id of ids) {
        awareness.states.set(id, { fake: true });
        awareness.meta.set(id, { clock: 1, lastUpdated: 0 });
      }
      own.push(...ids);
      socket.send(
        message(name, AWARENESS, (encoder) => {
          encoding.writeVarUint8Array(
            encoder,
            encodeAwarenessUpdate(awareness, ids),
          );
        }),
      );
    }
    // 이미 띄운 상태를 바꾸는 것은 막지 않는다. 앞의 메시지를 다 처리했다는 표시로도 쓴다.
    const last = new Awareness(new Y.Doc());
    onTestFinished(() => {
      last.destroy();
    });
    last.states.set(1_000, { marker: "끝" });
    last.meta.set(1_000, { clock: 2, lastUpdated: 0 });
    const arrived = awarenessMarker(watcher.provider, "끝");
    socket.send(
      message(name, AWARENESS, (encoder) => {
        encoding.writeVarUint8Array(
          encoder,
          encodeAwarenessUpdate(last, [1_000]),
        );
      }),
    );
    await arrived;

    const seen = watcher.provider.awareness?.getStates();
    expect(own.filter((id) => seen?.has(id))).toHaveLength(
      DEFAULT_LIMITS.maxAwarenessStates,
    );
  });

  it("핀 300개를 하나씩 만들고 10명이 커서를 초당 20번 움직여도 막히지 않는다", async () => {
    const { url } = await startServer({ storage: new MemoryStorage() });
    const tripId = randomUUID();
    const name = tripDocumentName(tripId);
    const people = await Promise.all(
      Array.from({ length: 10 }, async () =>
        connect(url, name, await token({ tripId })),
      ),
    );
    await Promise.all(people.map((person) => person.synced));
    let closedCount = 0;
    for (const { provider } of people) {
      provider.on("disconnect", () => {
        closedCount += 1;
      });
    }

    const [first] = people;
    if (first === undefined) throw new Error("사람이 없다");
    for (let i = 0; i < 300; i += 1) {
      addPin(first.document, `장소 ${String(i)}`);
    }
    for (let tick = 0; tick < 60; tick += 1) {
      for (const [i, { provider }] of people.entries()) {
        provider.setAwarenessField("cursor", { lat: 35 + tick, lng: 129 + i });
      }
      await sleep(50);
    }

    await eventually(() => {
      for (const { document, provider } of people) {
        expect(document.getMap("pins").size).toBe(300);
        const cursors = [...(provider.awareness?.getStates().values() ?? [])];
        expect(cursors).toHaveLength(10);
        for (const state of cursors) {
          expect((state.cursor as { lat: number }).lat).toBe(35 + 59);
        }
      }
    });
    expect(closedCount).toBe(0);
  });
});

describe("로그 (결정 0051)", () => {
  it("문서 이름에 줄바꿈을 넣어도 로그 줄을 꾸미지 못하고, 토큰은 남지 않는다", async () => {
    const lines: string[] = [];
    for (const method of ["log", "warn", "error"] as const) {
      const spy = vi
        .spyOn(console, method)
        .mockImplementation((...parts: unknown[]) => {
          lines.push(parts.map(String).join(" "));
        });
      onTestFinished(() => {
        spy.mockRestore();
      });
    }
    const { url } = await startServer({
      storage: new MemoryStorage(),
      quiet: false,
    });
    lines.length = 0;

    const tripId = randomUUID();
    const bad = connect(url, "trip:1\n가짜 로그 줄", "비밀-토큰-값");
    expect(await bad.authenticationFailed).toBe("permission-denied");
    const signed = await token({ tripId });
    const other = connect(url, "trip:2\r\n가짜 로그 줄", signed);
    expect(await other.authenticationFailed).toBe("permission-denied");

    const ours = lines.filter((line) => line.includes("trip:"));
    expect(ours.length).toBeGreaterThanOrEqual(2);
    for (const line of ours) {
      expect(line).not.toMatch(/[\r\n]/);
    }
    expect(lines.join("\n")).not.toContain("비밀-토큰-값");
    expect(lines.join("\n")).not.toContain(signed);
  });
});
