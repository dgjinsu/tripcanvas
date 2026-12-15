import { Pool } from "pg";
import type { PostgresConfig } from "./config.js";

/** 여행 문서를 저장할 때 함께 적는 여행 요약(결정 0010). */
export interface TripSummary {
  tripId: string;
  pinCount: number;
}

/**
 * Yjs 저장본을 읽고 쓰는 곳. 테이블은 api의 Flyway가 만든다(결정 0013).
 * 이 서버는 테이블을 만들거나 고치지 않는다.
 */
export interface DocumentStorage {
  /** 쓸 테이블이 있는지 본다. 없으면 던진다. */
  check(): Promise<void>;
  /** 저장본을 읽는다. 없으면 null이다. */
  load(name: string): Promise<Uint8Array | null>;
  /**
   * 저장본을 덮어쓴다. 요약이 있으면 같은 트랜잭션에서 함께 덮어쓴다.
   * 여행이 지워졌으면 아무것도 쓰지 않고 정상으로 끝난다(결정 0036). 다시 할 일이 아니다.
   */
  store(
    name: string,
    state: Uint8Array,
    summary: TripSummary | null,
  ): Promise<void>;
  /** 연결을 닫는다. */
  close(): Promise<void>;
}

export function createPool(config: PostgresConfig): Pool {
  const pool = new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password: config.password,
    max: 5,
    // DB가 응답 없이 멈춰도 저장이 잠금을 쥔 채 끝없이 기다리지 않게 한다. 실패한 저장은 서버가 다시 한다.
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
    query_timeout: 15_000,
  });
  // 쉬고 있는 연결이 끊겨도 프로세스가 죽지 않게 한다. 다음 쿼리가 새 연결을 연다.
  pool.on("error", (error) => {
    console.error("PostgreSQL 연결 오류", error);
  });
  return pool;
}

/**
 * `yjs_document.trip_id`가 `trip`을 가리키는 외래 키(api V4 마이그레이션).
 * 여행을 지우면 DB가 저장본도 지우고, 지운 여행의 문서를 늦게 저장하려 하면 이 키가 막는다.
 */
export const DOCUMENT_TRIP_FK = "yjs_document_trip_id_fk";

/** 지운 여행의 문서를 저장하려다 외래 키에 막혔는가. */
export function isDeletedTripError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const { code, constraint } = error as {
    code?: unknown;
    constraint?: unknown;
  };
  return code === "23503" && constraint === DOCUMENT_TRIP_FK;
}

// 문서 이름 `trip:{여행 id}`, `page:{여행 id}:{핀 id}`에서 여행 id를 꺼낸다. V4의 생성 열 trip_id와 같은 값이다.
const DOCUMENT_TRIP_ID =
  /^(?:trip|page):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?::|$)/i;

/** 문서 이름의 여행 id. 모양이 다르면 null이다. */
export function documentTripId(name: string): string | null {
  return DOCUMENT_TRIP_ID.exec(name)?.[1] ?? null;
}

/** PostgreSQL의 `yjs_document`, `trip_summary`에 읽고 쓴다. */
export class PostgresStorage implements DocumentStorage {
  constructor(
    private readonly pool: Pool,
    private readonly warn: (message: string) => void = console.warn,
  ) {}

  async check(): Promise<void> {
    for (const table of ["yjs_document", "trip_summary"]) {
      const result = await this.pool.query<{ found: string | null }>(
        "select to_regclass($1)::text as found",
        [table],
      );
      if (result.rows[0]?.found == null) {
        throw new Error(
          `${table} 테이블이 없다. api 서버를 한 번 띄워 Flyway 마이그레이션을 돌린다`,
        );
      }
    }
  }

  async load(name: string): Promise<Uint8Array | null> {
    const result = await this.pool.query<{ state: Buffer }>(
      "select state from yjs_document where name = $1",
      [name],
    );
    return result.rows[0]?.state ?? null;
  }

  async store(
    name: string,
    state: Uint8Array,
    summary: TripSummary | null,
  ): Promise<void> {
    const client = await this.pool.connect();
    // 되돌리기마저 실패한 연결은 풀에 돌려주지 않고 버린다.
    let broken = false;
    try {
      await client.query("begin");
      const tripId = documentTripId(name);
      if (tripId !== null) {
        // 여행 지우기와 같은 순서로 잠근다. 지우기는 trip을 잠근 뒤 trip_summary, yjs_document를 지운다.
        // 저장이 yjs_document를 먼저 잠그면 서로 기다리다 교착이 난다(결정 0036).
        const trip = await client.query(
          "select 1 from trip where id = $1::uuid for key share",
          [tripId],
        );
        if (trip.rowCount === 0) {
          await client.query("rollback");
          this.warn(`지운 여행의 문서라 저장하지 않았다 (${name})`);
          return;
        }
      }
      await client.query(
        `insert into yjs_document (name, state, saved_at)
         values ($1, $2, now())
         on conflict (name) do update
           set state = excluded.state, saved_at = excluded.saved_at`,
        [name, Buffer.from(state.buffer, state.byteOffset, state.byteLength)],
      );
      if (summary !== null) {
        // 여행 행이 없으면(지운 여행 등) 요약을 건너뛴다. FK 오류로 저장본까지 못 쓰게 두지 않는다.
        await client.query(
          `insert into trip_summary (trip_id, pin_count, updated_at)
           select $1::uuid, $2::integer, now()
           where exists (select 1 from trip where id = $1::uuid)
           on conflict (trip_id) do update
             set pin_count = excluded.pin_count, updated_at = excluded.updated_at`,
          [summary.tripId, summary.pinCount],
        );
      }
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => {
        broken = true;
      });
      if (isDeletedTripError(error)) {
        // 여행을 지웠다. 저장본은 DB가 이미 지웠고, 다시 써도 막히니 다시 하지 않는다.
        this.warn(`지운 여행의 문서라 저장하지 않았다 (${name})`);
        return;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
