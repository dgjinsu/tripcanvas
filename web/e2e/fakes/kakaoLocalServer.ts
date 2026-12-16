import { createServer } from "node:http";
import { FAKE_PLACES, type FakePlace } from "./places";

// 카카오 로컬 API(dapi.kakao.com)를 흉내 낸다. API 서버가 TRIPCANVAS_KAKAO_LOCAL_BASEURL로 부른다.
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

/** 경로마다 정한 응답. 모르는 경로면 null이다 */
function answer(url: URL, places: readonly FakePlace[]): unknown {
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

export async function startFakeKakaoLocal(
  host: string,
  port: number,
  {
    places = FAKE_PLACES,
    delayMs = 0,
  }: { places?: readonly FakePlace[]; delayMs?: number } = {},
): Promise<() => Promise<void>> {
  const server = createServer((request, response) => {
    const body = answer(
      new URL(request.url ?? "/", `http://${host}:${port}`),
      places,
    );
    setTimeout(() => {
      response.writeHead(body === null ? 404 : 200, {
        "Content-Type": "application/json;charset=UTF-8",
      });
      response.end(JSON.stringify(body ?? {}));
    }, delayMs);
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
