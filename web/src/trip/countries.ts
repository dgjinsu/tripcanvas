// 여행의 나라(결정 0088). 국내(KR)면 카카오 지도와 검색을, 다른 나라면 해외 지도와 검색을 쓴다(결정 0087).
// React와 DOM을 가져오지 않는 순수 함수다.
import type { LatLng } from "../geo/latLng";

/** 국내 여행의 나라 코드. 나라를 모르는 여행도 국내로 본다 */
export const DOMESTIC = "KR";

/** 고를 수 있게 앞에 둔 나라. 처음 지도를 그 나라 가운데에 둔다 */
export interface Country {
  /** ISO 3166-1 alpha-2 */
  code: string;
  name: string;
  /** 처음 지도의 가운데 */
  center: LatLng;
  /** 처음 지도의 확대. 지도 어댑터의 레벨이다. 작을수록 가깝다 */
  level: number;
}

/** 한국에서 자주 가는 나라. 이 순서로 고르기 목록의 앞에 둔다 */
export const POPULAR_COUNTRIES: readonly Country[] = [
  { code: "JP", name: "일본", center: { lat: 36.2, lng: 138.25 }, level: 15 },
  { code: "VN", name: "베트남", center: { lat: 16, lng: 106 }, level: 15 },
  { code: "TH", name: "태국", center: { lat: 15, lng: 101 }, level: 15 },
  { code: "TW", name: "대만", center: { lat: 23.7, lng: 121 }, level: 13 },
  { code: "CN", name: "중국", center: { lat: 35, lng: 104 }, level: 16 },
  { code: "HK", name: "홍콩", center: { lat: 22.32, lng: 114.17 }, level: 10 },
  { code: "MO", name: "마카오", center: { lat: 22.17, lng: 113.55 }, level: 9 },
  { code: "PH", name: "필리핀", center: { lat: 12.5, lng: 122 }, level: 15 },
  {
    code: "SG",
    name: "싱가포르",
    center: { lat: 1.35, lng: 103.82 },
    level: 9,
  },
  { code: "MY", name: "말레이시아", center: { lat: 4, lng: 109.5 }, level: 15 },
  {
    code: "ID",
    name: "인도네시아",
    center: { lat: -2.5, lng: 118 },
    level: 16,
  },
  { code: "LA", name: "라오스", center: { lat: 18.5, lng: 103 }, level: 14 },
  {
    code: "KH",
    name: "캄보디아",
    center: { lat: 12.6, lng: 104.9 },
    level: 13,
  },
  { code: "MN", name: "몽골", center: { lat: 46.8, lng: 103.8 }, level: 15 },
  { code: "GU", name: "괌", center: { lat: 13.45, lng: 144.78 }, level: 10 },
  {
    code: "MP",
    name: "북마리아나 제도(사이판)",
    center: { lat: 15.19, lng: 145.75 },
    level: 11,
  },
  { code: "US", name: "미국", center: { lat: 39.5, lng: -98.35 }, level: 17 },
  { code: "CA", name: "캐나다", center: { lat: 56.1, lng: -106.3 }, level: 17 },
  { code: "AU", name: "호주", center: { lat: -25.3, lng: 133.8 }, level: 16 },
  { code: "NZ", name: "뉴질랜드", center: { lat: -41, lng: 174 }, level: 15 },
  { code: "GB", name: "영국", center: { lat: 54, lng: -2.5 }, level: 15 },
  { code: "FR", name: "프랑스", center: { lat: 46.6, lng: 2.4 }, level: 15 },
  { code: "IT", name: "이탈리아", center: { lat: 42.5, lng: 12.5 }, level: 15 },
  { code: "ES", name: "스페인", center: { lat: 40.2, lng: -3.7 }, level: 15 },
  { code: "DE", name: "독일", center: { lat: 51.2, lng: 10.4 }, level: 15 },
  { code: "CH", name: "스위스", center: { lat: 46.8, lng: 8.2 }, level: 13 },
  { code: "TR", name: "튀르키예", center: { lat: 39, lng: 35.2 }, level: 15 },
];

/** ISO 3166-1 alpha-2 코드 모두. 목록에 없는 나라를 고를 때 쓴다 */
const ALL_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );

const KNOWN = new Set(ALL_CODES);

/** 나라 코드로 쓸 수 있는 값. API 서버도 같은 목록(ISO 3166-1 alpha-2)으로 다시 본다 */
export function isCountryCode(value: unknown): value is string {
  return typeof value === "string" && KNOWN.has(value);
}

/** 여행의 나라. 나라를 모르던 때 저장한 여행 정보에는 값이 없어 국내로 본다 */
export function tripCountry(trip: { country?: string | undefined }): string {
  return isCountryCode(trip.country) ? trip.country : DOMESTIC;
}

/** 해외 여행이면 true다. 지도와 장소 검색이 카카오가 아니다 */
export function isOverseas(trip: { country?: string | undefined }): boolean {
  return tripCountry(trip) !== DOMESTIC;
}

let names: Intl.DisplayNames | null | undefined;

function displayNames(): Intl.DisplayNames | null {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(["ko"], { type: "region" });
    } catch {
      names = null;
    }
  }
  return names;
}

/** 나라 이름. 앞에 둔 나라는 그 이름을, 나머지는 브라우저가 아는 한국어 이름을 쓴다 */
export function countryName(code: string): string {
  if (code === DOMESTIC) {
    return "대한민국";
  }
  const popular = POPULAR_COUNTRIES.find((country) => country.code === code);
  if (popular) {
    return popular.name;
  }
  return displayNames()?.of(code) ?? code;
}

let others: readonly { code: string; name: string }[] | null = null;

/** 목록에 앞에 둔 나라가 아닌 나라. 한국어 이름 순서다. 국내는 뺀다 */
export function otherCountries(): readonly { code: string; name: string }[] {
  if (others === null) {
    const popular = new Set(POPULAR_COUNTRIES.map((country) => country.code));
    others = ALL_CODES.filter((code) => code !== DOMESTIC && !popular.has(code))
      .map((code) => ({ code, name: countryName(code) }))
      .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }
  return others;
}

/** 앞에 둔 나라가 아니면 처음 지도를 온 세계로 둔다 */
export const WORLD_VIEW = { center: { lat: 20, lng: 120 }, level: 18 };

/** 해외 여행의 처음 지도. 국내면 null이다. 카카오 지도는 따로 처음 자리를 정한다 */
export function overseasView(
  code: string,
): { center: LatLng; level: number } | null {
  if (code === DOMESTIC) {
    return null;
  }
  const popular = POPULAR_COUNTRIES.find((country) => country.code === code);
  return popular
    ? { center: popular.center, level: popular.level }
    : WORLD_VIEW;
}
