// API 서버를 부르는 도우미. 화면과 API는 같은 출처라서 쿠키가 그대로 간다(결정 0014).

/** 누구로 부르는가. 세션은 만든 사람의 쿠키, 참여자는 JWT다. */
export type Auth =
  | { type: "none" }
  | { type: "session" }
  | { type: "participant"; token: string };

/** 서버에 닿지 못했을 때의 상태 값. */
export const NETWORK_ERROR_STATUS = 0;

/** API가 실패를 돌려줬거나 서버에 닿지 못했다. `code`는 ProblemDetail의 `code`다. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly detail: string | null;
  /** 몇 초 뒤에 다시 부를 수 있는지(`Retry-After`). 서버가 알려 주지 않았으면 null이다 */
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string | null,
    detail: string | null,
    retryAfter: number | null = null,
  ) {
    super(`API ${status} ${code ?? ""}`.trim());
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
    this.retryAfter = retryAfter;
  }
}

export const CSRF_COOKIE = "XSRF-TOKEN";
export const CSRF_HEADER = "X-XSRF-TOKEN";

/** `document.cookie` 꼴의 글에서 쿠키 하나를 꺼낸다. */
export function readCookie(cookies: string, name: string): string | null {
  for (const part of cookies.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) {
      continue;
    }
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim());
    }
  }
  return null;
}

function changesState(method: string): boolean {
  return method !== "GET" && method !== "HEAD";
}

/**
 * 요청 헤더를 만든다.
 * 세션으로 무엇을 바꾸는 요청에는 `XSRF-TOKEN` 쿠키 값을 `X-XSRF-TOKEN`에 담는다.
 * 참여자 요청에는 `Authorization: Bearer`를 붙인다.
 */
export function buildHeaders(
  method: string,
  auth: Auth,
  cookies: string,
  hasBody: boolean,
): Record<string, string> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (hasBody) {
    headers["Content-Type"] = "application/json";
  }
  if (auth.type === "participant") {
    headers.Authorization = `Bearer ${auth.token}`;
  }
  if (auth.type === "session" && changesState(method)) {
    const csrf = readCookie(cookies, CSRF_COOKIE);
    if (csrf !== null) {
      headers[CSRF_HEADER] = csrf;
    }
  }
  return headers;
}

/** `Retry-After`를 초로 읽는다. 초와 날짜를 모두 쓸 수 있는 머리글이다. 읽을 수 없으면 null이다. */
export function readRetryAfter(
  value: string | null,
  now = Date.now(),
): number | null {
  if (value === null || value.trim() === "") {
    return null;
  }
  const seconds = /^\s*\d+\s*$/.test(value)
    ? Number(value)
    : Math.ceil((Date.parse(value) - now) / 1000);
  return Number.isFinite(seconds) ? Math.max(0, seconds) : null;
}

/** 실패 응답에서 ProblemDetail의 `code`와 `detail`을 읽는다. 본문이 JSON이 아니면 둘 다 null이다. */
export async function toApiError(response: Response): Promise<ApiError> {
  let code: string | null = null;
  let detail: string | null = null;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null) {
      const record = body as Record<string, unknown>;
      code = typeof record.code === "string" ? record.code : null;
      detail = typeof record.detail === "string" ? record.detail : null;
    }
  } catch {
    // 프록시가 돌려준 HTML이나 빈 본문이다.
  }
  return new ApiError(
    response.status,
    code,
    detail,
    readRetryAfter(response.headers.get("Retry-After")),
  );
}

function currentCookies(): string {
  return typeof document === "undefined" ? "" : document.cookie;
}

/** 세션 요청 전에 CSRF 쿠키가 없으면 `GET /api/me`로 심어 둔다. 로그인 전이면 401이어도 괜찮다. */
async function ensureCsrfCookie(): Promise<void> {
  if (readCookie(currentCookies(), CSRF_COOKIE) !== null) {
    return;
  }
  try {
    await fetch("/api/me", { headers: { Accept: "application/json" } });
  } catch {
    // 본 요청에서 다시 실패하고 그 오류를 보여 준다.
  }
}

export interface RequestOptions {
  auth?: Auth;
  body?: unknown;
}

/** API를 부르고 JSON을 돌려준다. 202와 204면 undefined다. 실패하면 ApiError를 던진다. */
export async function apiRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  { auth = { type: "none" }, body }: RequestOptions = {},
): Promise<T> {
  if (auth.type === "session" && changesState(method)) {
    await ensureCsrfCookie();
  }
  const hasBody = body !== undefined;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: buildHeaders(method, auth, currentCookies(), hasBody),
      body: hasBody ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(NETWORK_ERROR_STATUS, null, null);
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  // 202(받고 뒤에서 하는 일)와 204는 본문이 없다.
  if (response.status === 204 || response.status === 202) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

/**
 * 바이트를 그대로 보내고 JSON을 받는다. 사진 올리기(결정 0034)에 쓴다. 참여자 토큰 요청이라 CSRF가 없다.
 * 실패하면 ApiError를 던진다.
 */
export async function apiSendBytes<T>(
  path: string,
  token: string,
  body: Blob,
  contentType: string,
): Promise<T> {
  const response = await send(path, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "Content-Type": contentType,
    },
    body,
  });
  return (await response.json()) as T;
}

/** 파일을 받는다. `<img>`는 토큰을 싣지 못해서 사진은 이것으로 받아 blob 주소로 그린다(결정 0034). */
export async function apiGetBlob(path: string, token: string): Promise<Blob> {
  const response = await send(path, {
    method: "GET",
    headers: {
      Accept: "image/*, application/problem+json",
      Authorization: `Bearer ${token}`,
    },
  });
  return response.blob();
}

async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin", ...init });
  } catch {
    throw new ApiError(NETWORK_ERROR_STATUS, null, null);
  }
  if (!response.ok) {
    throw await toApiError(response);
  }
  return response;
}

export function isApiError(error: unknown, status?: number): error is ApiError {
  return (
    error instanceof ApiError &&
    (status === undefined || error.status === status)
  );
}
