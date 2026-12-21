// 가짜 카카오 로컬 서버가 돌려주는 장소. 모두 지어낸 곳이다.

export interface FakePlace {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
}

/** 핀이 없는 여행은 지역("부산")을 찾아 지도를 옮긴다 */
const REGION: FakePlace = {
  id: "900001",
  name: "부산 가짜역",
  address: "부산 동구 가짜대로 1",
  lat: 35.1151,
  lng: 129.0415,
};

export const WAVE_HOTEL: FakePlace = {
  id: "900101",
  name: "해운대 파도호텔",
  address: "부산 해운대구 가짜해변로 1",
  lat: 35.1587,
  lng: 129.1604,
};

export const MOON_STAY: FakePlace = {
  id: "900102",
  name: "광안리 달빛스테이",
  address: "부산 수영구 가짜해변로 2",
  lat: 35.1532,
  lng: 129.1187,
};

export const ALLEY_HOUSE: FakePlace = {
  id: "900103",
  name: "서면 골목게스트하우스",
  address: "부산 부산진구 가짜골목길 3",
  lat: 35.1577,
  lng: 129.0592,
};

/** "남포 부두호텔"로 찾으면 본관과 별관이 함께 나온다. 사람이 하나를 고르는 흐름을 지난다 */
export const PIER_HOTEL: FakePlace = {
  id: "900104",
  name: "남포 부두호텔 본관",
  address: "부산 중구 가짜부두길 4",
  lat: 35.0979,
  lng: 129.0301,
};

const PIER_HOTEL_ANNEX: FakePlace = {
  id: "900105",
  name: "남포 부두호텔 별관",
  address: "부산 중구 가짜부두길 6",
  lat: 35.0985,
  lng: 129.0312,
};

export const FAKE_PLACES: readonly FakePlace[] = [
  REGION,
  WAVE_HOTEL,
  MOON_STAY,
  ALLEY_HOUSE,
  PIER_HOTEL,
  PIER_HOTEL_ANNEX,
];
