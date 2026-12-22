import { Client, type Pool } from "pg";
import { setTimeout as sleep } from "node:timers/promises";
import type { PostgresConfig } from "./config.js";

/**
 * 참여자가 아직 여행에 있는지 본다(결정 0036).
 * 토큰 서명이 맞아도 만든 사람이 내보냈거나 여행을 지웠으면 들이지 않는다.
 */
export interface ParticipantAccess {
  /** 내보냈거나, 참여자 행이 없거나, 여행이 지워졌으면 false다. DB 오류면 던진다. */
  isActive(participantId: string, tripId: string): Promise<boolean>;
}

/** `participant` 행을 읽는다. 테이블은 api의 Flyway가 만든다(결정 0013). */
export class PostgresAccess implements ParticipantAccess {
  constructor(private readonly pool: Pool) {}

  /** 쓸 열이 있는지 본다. 없으면 던진다. */
  async check(): Promise<void> {
    const result = await this.pool.query<{ found: boolean }>(
      `select exists (
         select 1 from information_schema.columns
         where table_name = 'participant' and column_name = 'removed_at'
       ) as found`,
    );
    if (result.rows[0]?.found !== true) {
      throw new Error(
        "participant.removed_at 열이 없다. api 서버를 한 번 띄워 Flyway 마이그레이션을 돌린다",
      );
    }
  }

  async isActive(participantId: string, tripId: string): Promise<boolean> {
    const result = await this.pool.query(
      `select 1 from participant
       where id = $1::uuid and trip_id = $2::uuid and removed_at is null`,
      [participantId, tripId],
    );
    return result.rowCount !== null && result.rowCount > 0;
  }
}

/** API 서버가 참여자를 내보내거나 여행을 지울 때 `pg_notify`로 보내는 채널. */
export const ACCESS_CHANNEL = "tripcanvas_access";

/**
 * 받은 알림. `{여행 id}`면 여행을 지웠고, `{여행 id}:{참여자 id}`면 그 참여자를 내보냈거나 권한을 편집으로 올렸다(결정 0103).
 * 어느 쪽이든 서버는 그 여행의 열린 연결을 모두 다시 본다.
 */
export interface AccessNotice {
  tripId: string;
  participantId: string | null;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const NOTICE_PATTERN = new RegExp(`^(${UUID})(?::(${UUID}))?$`, "i");

/** 알림 내용을 읽는다. 모양이 틀리면 null이다. */
export function parseAccessNotice(
  payload: string | undefined,
): AccessNotice | null {
  const match = NOTICE_PATTERN.exec(payload ?? "");
  if (match?.[1] === undefined) {
    return null;
  }
  return {
    tripId: match[1].toLowerCase(),
    participantId: match[2]?.toLowerCase() ?? null,
  };
}

export interface AccessWatcherOptions {
  /** 처음 다시 연결하기 전에 기다리는 시간(ms). 실패할 때마다 두 배로 늘린다. */
  retryInitialMs?: number;
  /** 다시 연결하기 전에 기다리는 가장 긴 시간(ms). */
  retryMaxMs?: number;
  /** 알림 연결이 살아 있는지 쿼리로 보는 간격(ms). 반쯤 끊긴 연결은 오류가 오지 않는다. */
  pingMs?: number;
  /** 로그를 끈다. 테스트에서 쓴다. */
  quiet?: boolean;
}

/**
 * `LISTEN tripcanvas_access`를 전용 연결로 듣는다.
 * 알림을 받으면 `onNotice(그 여행 id)`를 부른다.
 * LISTEN 연결이 열릴 때마다 `onNotice(null)`을 부른다. 끊긴 사이 놓친 알림이 있을 수 있어서 모든 연결을 다시 보게 한다.
 * 연결이 끊기면 1초부터 두 배씩 30초까지 기다렸다 다시 연결한다.
 */
export class AccessWatcher {
  private client: Client | null = null;
  private pid: number | null = null;
  private closed = false;
  private running: Promise<void> | null = null;
  private readonly closedSignal: Promise<void>;
  private signalClosed: () => void = () => undefined;
  private readonly retryInitialMs: number;
  private readonly retryMaxMs: number;
  private readonly pingMs: number;
  private readonly warn: (message: string) => void;

  constructor(
    private readonly config: PostgresConfig,
    private readonly onNotice: (tripId: string | null) => void,
    {
      retryInitialMs = 1_000,
      retryMaxMs = 30_000,
      pingMs = 30_000,
      quiet = false,
    }: AccessWatcherOptions = {},
  ) {
    this.retryInitialMs = retryInitialMs;
    this.retryMaxMs = retryMaxMs;
    this.pingMs = pingMs;
    this.warn = quiet
      ? () => undefined
      : (message) => {
          console.warn(message);
        };
    this.closedSignal = new Promise<void>((resolve) => {
      this.signalClosed = resolve;
    });
  }

  /** 듣기 시작한다. 첫 연결을 해 보면 끝난다. 첫 연결이 실패해도 뒤에서 계속 다시 한다. */
  start(): Promise<void> {
    return new Promise<void>((firstAttempt) => {
      this.running = this.run(firstAttempt);
    });
  }

  /** 지금 LISTEN 연결의 서버 프로세스 id. 테스트가 연결을 끊어 볼 때 쓴다. */
  get backendPid(): number | null {
    return this.client === null ? null : this.pid;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.signalClosed();
    await this.running;
  }

  private async run(firstAttempt: () => void): Promise<void> {
    let attempt = 1;
    while (!this.closed) {
      // 이번 연결이 끊기면 풀린다. 연결마다 따로 만들어 지난 연결의 늦은 알림이 새 연결을 끊지 않게 한다.
      let signalEnded: () => void = () => undefined;
      const ended = new Promise<void>((resolve) => {
        signalEnded = resolve;
      });
      try {
        await this.listen(signalEnded);
        attempt = 1;
        firstAttempt();
        this.onNotice(null);
        await Promise.race([ended, this.closedSignal]);
      } catch (error) {
        firstAttempt();
        this.warn(
          `접근 알림을 듣지 못했다 (${String(attempt)}번째): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const client = this.client;
      this.client = null;
      await client?.end().catch(() => undefined);
      if (this.closed) {
        return;
      }
      const delay = Math.min(
        this.retryInitialMs * 2 ** (attempt - 1),
        this.retryMaxMs,
      );
      attempt += 1;
      await Promise.race([sleep(delay), this.closedSignal]);
    }
  }

  private async listen(onEnd: () => void): Promise<void> {
    const client = new Client({
      host: this.config.host,
      port: this.config.port,
      database: this.config.database,
      user: this.config.user,
      password: this.config.password,
      connectionTimeoutMillis: 5_000,
      // 알림은 드물어서 연결이 오래 논다. 반쯤 끊긴 연결을 알아채게 한다.
      keepAlive: true,
      query_timeout: 10_000,
    });
    this.client = client;
    // 연결한 뒤에 만든다. 끝나면 end()가 멈춘다.
    const ping: { timer?: ReturnType<typeof setInterval> } = {};
    const end = () => {
      clearInterval(ping.timer);
      onEnd();
    };
    // 연결이 끊겨도 프로세스가 죽지 않게 한다. 끊기면 다시 연결한다.
    client.on("error", (error) => {
      if (!this.closed) {
        this.warn(`접근 알림 연결이 끊겼다: ${error.message}`);
      }
      end();
    });
    client.on("end", end);
    client.on("notification", (message) => {
      if (message.channel !== ACCESS_CHANNEL) {
        return;
      }
      const notice = parseAccessNotice(message.payload);
      if (notice === null) {
        this.warn(`모양이 틀린 접근 알림을 버렸다: ${message.payload ?? ""}`);
        return;
      }
      this.onNotice(notice.tripId);
    });
    await client.connect();
    await client.query(`listen ${ACCESS_CHANNEL}`);
    const result = await client.query<{ pid: number }>(
      "select pg_backend_pid() as pid",
    );
    this.pid = result.rows[0]?.pid ?? null;
    // 오류도 끝도 오지 않는 연결이 있다. 쿼리가 실패하면 끊긴 것으로 보고 다시 연결한다.
    ping.timer = setInterval(() => {
      client.query("select 1").catch((error: unknown) => {
        if (!this.closed) {
          this.warn(
            `접근 알림 연결을 확인하지 못했다: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        end();
      });
    }, this.pingMs);
    ping.timer.unref();
  }
}
