// 해외 여행이 부르는 바깥 서버를 흉내 낸다. API 서버가 부르는 주소는 stack.ts가 환경 변수로 바꾼다.
// - Photon(photon.komoot.io): 영어로 찾는 해외 장소 검색과 좌표로 주소 찾기(결정 0087)
// - Nominatim(nominatim.openstreetmap.org): 한국어로 찾는 해외 장소 검색(결정 0096)
// - Frankfurter(api.frankfurter.dev): 가계부의 오늘 기준 환율(결정 0094)
// 응답 모양은 api/의 PhotonClient, NominatimClient, ExchangeRateClient가 읽는 필드만 맞춘다. 장소는 모두 지어낸 곳이다.

export interface FakeWorldPlace {
  /** OpenStreetMap의 노드 번호 */
  osmId: number;
  name: string;
  /** OSM 태그. API 서버가 한국어 카테고리로 옮긴다 */
  osmKey: string;
  osmValue: string;
  street: string;
  city: string;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
}

/** 해외 여행의 지역("오사카"). 핀이 없는 여행은 이 자리로 지도를 옮긴다. Nominatim이 한국어 이름으로 찾는다 */
export const OSAKA: FakeWorldPlace = {
  osmId: 9_900_000_001,
  name: "오사카",
  osmKey: "place",
  osmValue: "city",
  street: "",
  city: "오사카시",
  country: "일본",
  countryCode: "JP",
  lat: 34.6937,
  lng: 135.5023,
};

/** 영어로 찾는 곳. Photon이 답한다 */
export const NOODLE_BAR: FakeWorldPlace = {
  osmId: 9_900_000_101,
  name: "Namba Fake Noodle Bar",
  osmKey: "amenity",
  osmValue: "restaurant",
  street: "Fake Street",
  city: "Osaka",
  country: "Japan",
  countryCode: "JP",
  lat: 34.6655,
  lng: 135.5013,
};

/**
 * 한국어로 찾는 곳. Nominatim이 한국어 이름으로 답한다.
 * 위의 곳과 3km쯤 떨어져 있다. 지역을 보는 확대에서 두 핀이 한 묶음으로 합쳐지지 않는다.
 */
export const TAKOYAKI: FakeWorldPlace = {
  osmId: 9_900_000_102,
  name: "오사카성 가짜 타코야키",
  osmKey: "amenity",
  osmValue: "fast_food",
  street: "가짜 거리",
  city: "오사카시",
  country: "일본",
  countryCode: "JP",
  lat: 34.6873,
  lng: 135.5262,
};

/** Photon은 영어 이름만, Nominatim은 한국어 이름만 안다. 공개 서버와 같다 */
const PHOTON_PLACES: readonly FakeWorldPlace[] = [NOODLE_BAR];
const NOMINATIM_PLACES: readonly FakeWorldPlace[] = [OSAKA, TAKOYAKI];

/** 통화 1단위가 몇 원인지. 엔은 100엔에 950원이다 */
export const FAKE_RATES: Readonly<Record<string, number>> = { JPY: 9.5 };
/** Frankfurter가 알려 주는 기준 날짜 */
export const FAKE_RATE_DATE = "2030-07-01";

export interface WorldAnswer {
  status: number;
  value: unknown;
}

const found = (value: unknown): WorldAnswer => ({ status: 200, value });

const matches = (place: FakeWorldPlace, query: string) =>
  place.name.toLowerCase().includes(query.trim().toLowerCase());

/** GeoJSON Feature 하나. `osm_type`의 N은 노드다 */
function photonFeature(place: FakeWorldPlace) {
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: [place.lng, place.lat] },
    properties: {
      osm_type: "N",
      osm_id: place.osmId,
      osm_key: place.osmKey,
      osm_value: place.osmValue,
      name: place.name,
      street: place.street,
      housenumber: "1",
      city: place.city,
      country: place.country,
      countrycode: place.countryCode,
    },
  };
}

/** jsonv2 결과 하나. 공개 서버처럼 좌표와 번호를 글로 준다 */
function nominatimResult(place: FakeWorldPlace) {
  return {
    osm_type: "node",
    osm_id: String(place.osmId),
    lat: String(place.lat),
    lon: String(place.lng),
    category: place.osmKey,
    type: place.osmValue,
    name: place.name,
    address: {
      road: place.street || undefined,
      city: place.city,
      country: place.country,
      country_code: place.countryCode.toLowerCase(),
    },
  };
}

/** 가장 가까운 곳. 좌표로 주소를 찾을 때 쓴다 */
function nearest(lat: number, lng: number): FakeWorldPlace | undefined {
  return [...PHOTON_PLACES].sort(
    (a, b) =>
      Math.hypot(a.lat - lat, a.lng - lng) -
      Math.hypot(b.lat - lat, b.lng - lng),
  )[0];
}

/** 해외 검색과 환율의 응답. 모르는 경로면 null이다 */
export function answerWorld(url: URL): WorldAnswer | null {
  const query = url.searchParams;
  switch (url.pathname) {
    case "/api": {
      const q = query.get("q") ?? "";
      return found({
        type: "FeatureCollection",
        features: PHOTON_PLACES.filter((p) => matches(p, q)).map(photonFeature),
      });
    }
    case "/reverse": {
      const place = nearest(Number(query.get("lat")), Number(query.get("lon")));
      return found({
        type: "FeatureCollection",
        features: place === undefined ? [] : [photonFeature(place)],
      });
    }
    case "/search": {
      const q = query.get("q") ?? "";
      return found(
        NOMINATIM_PLACES.filter((p) => matches(p, q)).map(nominatimResult),
      );
    }
  }
  // GET /v2/rate/{통화}/KRW. 모르는 통화는 Frankfurter처럼 422다.
  const currency = /^\/v2\/rate\/([A-Z]{3})\/KRW$/i
    .exec(url.pathname)?.[1]
    ?.toUpperCase();
  if (currency !== undefined) {
    const value = FAKE_RATES[currency];
    return value === undefined
      ? { status: 422, value: { message: "not supported" } }
      : found({
          date: FAKE_RATE_DATE,
          base: currency,
          quote: "KRW",
          rate: value,
        });
  }
  return null;
}
