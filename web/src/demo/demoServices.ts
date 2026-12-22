// 견본 여행이 API 서버 대신 쓰는 것(결정 0068). 모두 이 파일 안의 값으로 답한다. 아무것도 부르거나 저장하지 않는다.
import type { ExchangeRate, NearestStation, Place } from "../api/endpoints";
import type { DemoPlace } from "../collab/demoImport";
import type { KeyValueStorage } from "../auth/tokenStorage";
import { distanceMeters } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { PlaceSearch } from "../places/placeSearch";
import type { TripServices } from "../tripMap/tripServices";

/** 검색으로 찾을 수 있는 장소. 견본 동선에 없는 널리 알려진 공공 장소다. 좌표는 손으로 적은 어림값이다 */
const PLACES: [name: string, district: string, lat: number, lng: number][] = [
  ["태종대", "부산 영도구", 35.0516, 129.0872],
  ["해동용궁사", "부산 기장군", 35.1884, 129.2233],
  ["오륙도 스카이워크", "부산 남구", 35.1006, 129.1246],
  ["송도해수욕장", "부산 서구", 35.0757, 129.0171],
  ["송정해수욕장", "부산 해운대구", 35.1786, 129.1998],
  ["부산시민공원", "부산 부산진구", 35.1683, 129.0571],
  ["부산시립미술관", "부산 해운대구", 35.1667, 129.1371],
  ["해운대 달맞이길", "부산 해운대구", 35.1577, 129.181],
  ["범어사", "부산 금정구", 35.284, 129.0681],
];

/** 견본 장소의 id. 카카오 장소 id와 겹치지 않게 앞에 "demo-"를 붙인다 */
const demoPlaceId = (name: string) => `demo-${name}`;

const DEMO_PLACES: Place[] = PLACES.map(([name, district, lat, lng]) => ({
  placeId: demoPlaceId(name),
  name,
  category: null,
  address: district,
  roadAddress: null,
  phone: null,
  lat,
  lng,
  placeUrl: `https://map.kakao.com/link/search/${encodeURIComponent(name)}`,
}));

/** 견본 검색의 장소 id → 이름과 위치. 견본을 내 여행으로 만들 때 직접 핀으로 바꾸는 데 쓴다(결정 0102) */
export function demoSearchPlaces(): Record<string, DemoPlace> {
  return Object.fromEntries(
    PLACES.map(([name, , lat, lng]) => [
      demoPlaceId(name),
      { name, position: { lat, lng } },
    ]),
  );
}

const STATIONS: [name: string, lat: number, lng: number][] = [
  ["해운대역 2호선", 35.1637, 129.1588],
  ["동백역 2호선", 35.1613, 129.1485],
  ["광안역 2호선", 35.1577, 129.1131],
  ["수영역 2호선", 35.1656, 129.1148],
  ["서면역 1호선", 35.1577, 129.0592],
  ["전포역 2호선", 35.1529, 129.0653],
  ["부산역 1호선", 35.1152, 129.0397],
  ["자갈치역 1호선", 35.0972, 129.0265],
  ["남포역 1호선", 35.0979, 129.0347],
];

/** 이 거리(m) 안에 역이 없으면 없다고 답한다. API 서버와 같다(결정 0023) */
const STATION_RADIUS_METERS = 5000;
// 걷는 시간은 API 서버의 WalkingTime과 같은 식으로 어림한다.
const DETOUR = 1.3;
const METERS_PER_MINUTE = 67;

const compact = (text: string) => text.replace(/\s+/g, "").toLowerCase();

/** 낱말이 모두 이름이나 주소에 들어 있는 장소를 찾는다 */
export const demoPlaceSearch: PlaceSearch = {
  searchPlaces: (query) => {
    const words = query.split(/\s+/).map(compact).filter(Boolean);
    return Promise.resolve({
      places: DEMO_PLACES.filter((place) => {
        const text = compact(`${place.address} ${place.name}`);
        return words.length > 0 && words.every((word) => text.includes(word));
      }),
      isEnd: true,
    });
  },
  // 주소 칸에 그대로 나온다.
  addressAt: () =>
    Promise.resolve({
      address: "견본에서는 주소를 찾지 않아요",
      roadAddress: null,
    }),
};

/** 손으로 적은 역 가운데 가장 가까운 곳 */
export function demoNearestStation(latlng: LatLng): NearestStation {
  const [near] = STATIONS.map(([name, lat, lng]) => ({
    name,
    distance: Math.round(distanceMeters(latlng, { lat, lng })),
  })).sort((a, b) => a.distance - b.distance);
  if (!near || near.distance > STATION_RADIUS_METERS) {
    return { name: null, distance: null, walkMinutes: null };
  }
  return {
    ...near,
    walkMinutes: Math.max(
      1,
      Math.ceil((near.distance * DETOUR) / METERS_PER_MINUTE),
    ),
  };
}

/** 견본의 환율. 서버를 부르지 않는다. 지어낸 값이라 이 통화들만 있다 */
const DEMO_RATES: Readonly<Record<string, number>> = {
  JPY: 9.3,
  USD: 1_400,
  EUR: 1_500,
  CNY: 195,
  VND: 0.055,
  THB: 40,
  TWD: 44,
};

export function demoExchangeRate(currency: string): Promise<ExchangeRate> {
  const rate = DEMO_RATES[currency];
  return rate === undefined
    ? Promise.reject(new Error("견본에 없는 통화"))
    : Promise.resolve({
        currency,
        rate,
        date: new Date().toISOString().slice(0, 10),
      });
}

/** localStorage 대신 쓰는 메모리. 새로 고치면 사라진다 */
export function createMemoryStorage(): KeyValueStorage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

/** `seed`는 처음부터 저장소에 둘 값이다. 견본은 새 소식의 본 표시를 넣는다 */
export function createDemoServices(
  seed: Readonly<Record<string, string>> = {},
): TripServices {
  const storage = createMemoryStorage();
  for (const [key, value] of Object.entries(seed)) {
    storage.setItem(key, value);
  }
  return {
    search: demoPlaceSearch,
    searchSource:
      "견본에서는 태종대, 해동용궁사 같은 부산의 몇 곳만 찾을 수 있어요.",
    nearestStation: (latlng) => Promise.resolve(demoNearestStation(latlng)),
    stationSource: null,
    preview: null,
    travelTime: null,
    pages: false,
    openStorage: () => storage,
    // 핀 페이지가 없어서 사진도 없다. 기록은 미리 보기만 하고 링크를 만들지 않는다(결정 0082).
    recapPhotos: null,
    recapLink: null,
    // 견본은 나갈 여행이 없다. 첫 화면으로 가는 꺾쇠가 있다(결정 0085).
    leaveTrip: null,
    exchangeRate: demoExchangeRate,
    // 견본에는 알릴 친구가 없다. `이 기기 알림`을 그리지 않는다(결정 0092).
    push: null,
    // 견본은 국내 여행이다. 해외 장소의 영업시간을 부르지 않는다(결정 0105).
    placeDetails: null,
  };
}
