import { createServer, type IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import {
  fakeKakaoLogin,
  type FakeAnswer,
  type FakeKakaoApp,
} from "./kakaoLogin";
import { FAKE_PLACES, type FakePlace } from "./places";
import { answerWorld } from "./world";

// 카카오 서버를 한 포트에서 흉내 낸다. 로그인은 kakaoLogin.ts가, 장소 검색(dapi.kakao.com)은 이 파일이 답한다.
// 해외 검색(Photon, Nominatim)과 환율(Frankfurter)도 같은 포트에서 world.ts가 답한다. 경로가 겹치지 않는다.
// API 서버가 부르는 주소는 stack.ts가 환경 변수로 바꾼다.
// 응답 모양은 api/의 KakaoLocalClient가 읽는 필드만 맞춘다.
// 쓰는 쿼리 값만 읽는다. x, y, radius처럼 모르는 값은 무시한다.

function toDocument(place: FakePlace) {
  return {
    id: place.id,
    place_name: place.name,
    category_name: "여행 > 숙박",
    address_name: place.address,
    road_address_name: place.address,
    phone: "",
    x: String(place.lng),
    y: String(place.lat),
    place_url: `https://place.map.kakao.com/${place.id}`,
  };
}

/** 장소 검색의 응답. 모르는 경로면 null이다 */
function answerPlaces(url: URL, places: readonly FakePlace[]): unknown {
  switch (url.pathname) {
    case "/v2/local/search/keyword.json": {
      const query = url.searchParams.get("query") ?? "";
      const firstPage = (url.searchParams.get("page") ?? "1") === "1";
      const found = firstPage
        ? places.filter((place) => place.name.includes(query))
        : [];
      return { meta: { is_end: true }, documents: found.map(toDocument) };
    }
    case "/v2/local/search/category.json":
      // 숙소 비교표의 가까운 역(SW8). 어디서 물어도 같은 역이 400m 앞에 있다.
      return {
        meta: { is_end: true },
        documents: [
          {
            id: "900900",
            place_name: "가짜역 1호선",
            x: "129.06",
            y: "35.15",
            distance: "400",
          },
        ],
      };
    default:
      return null;
  }
}

export async function startFakeKakao(
  host: string,
  port: number,
  app: FakeKakaoApp,
  {
    places = FAKE_PLACES,
    delayMs = 0,
  }: { places?: readonly FakePlace[]; delayMs?: number } = {},
): Promise<() => Promise<void>> {
  const login = fakeKakaoLogin(app);
  const answer = async (request: IncomingMessage): Promise<FakeAnswer> => {
    const url = new URL(request.url ?? "/", `http://${host}:${port}`);
    const loggedIn = login({
      method: request.method ?? "GET",
      url,
      authorization: request.headers.authorization ?? "",
      body: await text(request),
    });
    if (loggedIn !== null) {
      return loggedIn;
    }
    const world = answerWorld(url);
    if (world !== null) {
      return {
        status: world.status,
        type: "application/json;charset=UTF-8",
        body: JSON.stringify(world.value),
      };
    }
    const found = answerPlaces(url, places);
    return {
      status: found === null ? 404 : 200,
      type: "application/json;charset=UTF-8",
      body: JSON.stringify(found ?? {}),
    };
  };
  const server = createServer((request, response) => {
    void answer(request).then(({ status, type, body }) => {
      setTimeout(() => {
        response.writeHead(status, { "Content-Type": type });
        response.end(body);
      }, delayMs);
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  return () =>
    new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
}
