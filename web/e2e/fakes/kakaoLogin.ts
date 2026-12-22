import { randomUUID } from "node:crypto";

// 카카오 로그인(kauth.kakao.com, kapi.kakao.com)을 흉내 낸다.
// 로그인 화면은 브라우저가 열고, 토큰과 사용자 정보는 API 서버가 부른다.
// 진짜 카카오처럼 키, 등록한 Redirect URI, 한 번만 쓰는 코드를 확인한다. 틀리면 로그인이 실패한다.

/** 카카오 콘솔에 등록하는 값 */
export interface FakeKakaoApp {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface FakeAccount {
  id: number;
  nickname: string;
}

/** 로그인 화면에서 고르는 계정. 이름은 여행에 그대로 보인다 */
export const OWNER_ACCOUNT: FakeAccount = {
  id: 4_200_000_001,
  nickname: "지민",
};

/** 해외 여행 장면의 계정. 장면이 나란히 돌므로 장면마다 다른 사람으로 로그인한다 */
export const OVERSEAS_ACCOUNT: FakeAccount = {
  id: 4_200_000_002,
  nickname: "하늘",
};

const ACCOUNTS: readonly FakeAccount[] = [OWNER_ACCOUNT, OVERSEAS_ACCOUNT];

export interface FakeAnswer {
  status: number;
  type: "application/json;charset=UTF-8" | "text/html;charset=UTF-8";
  body: string;
}

export interface FakeRequest {
  method: string;
  url: URL;
  authorization: string;
  body: string;
}

const json = (status: number, value: unknown): FakeAnswer => ({
  status,
  type: "application/json;charset=UTF-8",
  body: JSON.stringify(value),
});

const html = (status: number, body: string): FakeAnswer => ({
  status,
  type: "text/html;charset=UTF-8",
  body: `<!doctype html><html lang="ko"><title>가짜 카카오</title><body>${body}</body></html>`,
});

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");

/** 로그인 요청에 답하는 함수를 만든다. 로그인 경로가 아니면 null이다 */
export function fakeKakaoLogin(
  app: FakeKakaoApp,
): (request: FakeRequest) => FakeAnswer | null {
  /** 아직 토큰으로 바꾸지 않은 코드 */
  const codes = new Map<string, FakeAccount>();
  const tokens = new Map<string, FakeAccount>();

  /** GET /oauth/authorize. 동의 화면. 단추마다 카카오가 돌려보내는 주소가 걸려 있다 */
  const authorize = ({ url }: FakeRequest): FakeAnswer => {
    const query = url.searchParams;
    const state = query.get("state");
    if (
      query.get("client_id") !== app.clientId ||
      query.get("redirect_uri") !== app.redirectUri ||
      query.get("response_type") !== "code" ||
      query.get("scope") !== "profile_nickname" ||
      state === null
    ) {
      return html(400, "<h1>앱 설정과 맞지 않는 로그인 요청이에요</h1>");
    }
    const link = (text: string, params: Record<string, string>) => {
      const back = `${app.redirectUri}?${new URLSearchParams({ ...params, state })}`;
      return `<p><a href="${escapeHtml(back)}">${text}</a></p>`;
    };
    /** 계정마다 따로 코드를 만든다. 고른 계정의 코드만 토큰으로 바뀐다 */
    const accounts = ACCOUNTS.map((account) => {
      const code = randomUUID();
      codes.set(code, account);
      return link(`${account.nickname}(으)로 계속하기`, { code });
    });
    return html(
      200,
      `<h1>가짜 카카오 로그인</h1>
      ${accounts.join("\n")}
      ${link("끝난 코드로 돌아가기", { code: "expired-code" })}
      ${link("취소", {
        error: "access_denied",
        error_description: "User denied access",
      })}`,
    );
  };

  /** POST /oauth/token. 코드를 접근 토큰으로 바꾼다. 코드는 한 번만 쓴다 */
  const token = ({ method, body }: FakeRequest): FakeAnswer => {
    const form = new URLSearchParams(body);
    if (
      form.get("client_id") !== app.clientId ||
      form.get("client_secret") !== app.clientSecret
    ) {
      return json(401, { error: "invalid_client", error_code: "KOE010" });
    }
    const code = form.get("code") ?? "";
    const account = codes.get(code);
    codes.delete(code);
    if (
      method !== "POST" ||
      account === undefined ||
      form.get("grant_type") !== "authorization_code" ||
      form.get("redirect_uri") !== app.redirectUri
    ) {
      return json(400, { error: "invalid_grant", error_code: "KOE320" });
    }
    const accessToken = randomUUID();
    tokens.set(accessToken, account);
    return json(200, {
      token_type: "bearer",
      access_token: accessToken,
      expires_in: 21_599,
      refresh_token: randomUUID(),
      refresh_token_expires_in: 5_183_999,
      scope: "profile_nickname",
    });
  };

  /** GET /v2/user/me. 회원번호와 닉네임 */
  const user = ({ authorization }: FakeRequest): FakeAnswer => {
    const account = tokens.get(authorization.replace(/^Bearer /, ""));
    if (account === undefined) {
      return json(401, { msg: "this access token does not exist", code: -401 });
    }
    return json(200, {
      id: account.id,
      connected_at: "2030-01-01T00:00:00Z",
      properties: { nickname: account.nickname },
      kakao_account: {
        profile_nickname_needs_agreement: false,
        profile: { nickname: account.nickname },
      },
    });
  };

  return (request) => {
    switch (request.url.pathname) {
      case "/oauth/authorize":
        return authorize(request);
      case "/oauth/token":
        return token(request);
      case "/v2/user/me":
        return user(request);
      default:
        return null;
    }
  };
}
