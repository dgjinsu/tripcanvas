import type { KeyValueStorage } from "../auth/tokenStorage";

// 테스트에서만 쓰는 도우미다.

function base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export interface TokenFields {
  sub?: string;
  trip?: string;
  role?: "EDIT" | "VIEW";
  /** 만료 시각(초) */
  exp?: number;
  iss?: string;
}

/** 서명 없는 참여자 토큰. 화면은 서명을 확인하지 않으므로 내용만 맞으면 된다. */
export function makeToken(fields: TokenFields = {}): string {
  const payload = {
    iss: fields.iss ?? "tripcanvas",
    sub: fields.sub ?? "participant-1",
    trip: fields.trip ?? "trip-1",
    role: fields.role ?? "EDIT",
    iat: 1_700_000_000,
    exp: fields.exp ?? Math.floor(Date.now() / 1000) + 30 * 86_400,
  };
  return [
    base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" })),
    base64Url(JSON.stringify(payload)),
    "signature",
  ].join(".");
}

/** 메모리에만 두는 Storage */
export class MemoryStorage implements KeyValueStorage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export interface FakeRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

interface FakeResponse {
  status: number;
  body?: unknown;
}

/** 함수가 Promise를 돌려주면 그것이 풀릴 때까지 답하지 않는다. 답 순서를 정할 때 쓴다 */
export type FakeReply =
  | FakeResponse
  | ((request: FakeRequest) => FakeResponse | Promise<FakeResponse>);

/**
 * `"GET /api/me"` 꼴의 키로 응답을 정하는 가짜 fetch.
 * 정하지 않은 요청은 서버가 꺼진 것처럼 실패한다.
 */
export function fakeFetch(routes: Record<string, FakeReply>) {
  const calls: FakeRequest[] = [];
  const fetch = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const method = init.method ?? "GET";
    const request: FakeRequest = {
      method,
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(request);
    const route = routes[`${method} ${url}`];
    if (route === undefined) {
      throw new TypeError(`정하지 않은 요청: ${method} ${url}`);
    }
    const reply = typeof route === "function" ? await route(request) : route;
    await Promise.resolve();
    const isProblem = reply.status >= 400;
    return new Response(
      reply.body === undefined || reply.status === 204
        ? null
        : JSON.stringify(reply.body),
      {
        status: reply.status,
        headers: {
          "Content-Type": isProblem
            ? "application/problem+json"
            : "application/json",
        },
      },
    );
  };
  return { fetch, calls };
}

export function problem(status: number, code: string) {
  return { status, body: { status, code, title: code } };
}
