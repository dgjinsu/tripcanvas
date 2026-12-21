// 가계부의 통화(결정 0094). 나라 → 통화 표와 고르는 목록, 환율을 적는 단위. React와 DOM을 가져오지 않는다.
import { KRW } from "../collab/money";
import { POPULAR_COUNTRIES } from "./countries";

/**
 * 나라(ISO 3166-1 alpha-2) → 그 나라에서 일상으로 쓰는 통화(ISO 4217).
 * 통화가 여럿이면 여행자가 주로 쓰는 것을 고른다(파나마는 달러). 나라가 통화를 바꾸면 여기를 고친다.
 * 이미 적은 줄은 자기 통화를 갖고 있어서 바뀌지 않는다.
 */
const COUNTRY_CURRENCY = new Map(
  (
    "AD EUR,AE AED,AF AFN,AG XCD,AI XCD,AL ALL,AM AMD,AO AOA,AQ USD,AR ARS,AS USD,AT EUR,AU AUD,AW AWG,AX EUR," +
    "AZ AZN,BA BAM,BB BBD,BD BDT,BE EUR,BF XOF,BG EUR,BH BHD,BI BIF,BJ XOF,BL EUR,BM BMD,BN BND,BO BOB,BQ USD," +
    "BR BRL,BS BSD,BT BTN,BV NOK,BW BWP,BY BYN,BZ BZD,CA CAD,CC AUD,CD CDF,CF XAF,CG XAF,CH CHF,CI XOF,CK NZD," +
    "CL CLP,CM XAF,CN CNY,CO COP,CR CRC,CU CUP,CV CVE,CW XCG,CX AUD,CY EUR,CZ CZK,DE EUR,DJ DJF,DK DKK,DM XCD," +
    "DO DOP,DZ DZD,EC USD,EE EUR,EG EGP,EH MAD,ER ERN,ES EUR,ET ETB,FI EUR,FJ FJD,FK FKP,FM USD,FO DKK,FR EUR," +
    "GA XAF,GB GBP,GD XCD,GE GEL,GF EUR,GG GBP,GH GHS,GI GIP,GL DKK,GM GMD,GN GNF,GP EUR,GQ XAF,GR EUR,GS GBP," +
    "GT GTQ,GU USD,GW XOF,GY GYD,HK HKD,HM AUD,HN HNL,HR EUR,HT HTG,HU HUF,ID IDR,IE EUR,IL ILS,IM GBP,IN INR," +
    "IO USD,IQ IQD,IR IRR,IS ISK,IT EUR,JE GBP,JM JMD,JO JOD,JP JPY,KE KES,KG KGS,KH KHR,KI AUD,KM KMF,KN XCD," +
    "KP KPW,KR KRW,KW KWD,KY KYD,KZ KZT,LA LAK,LB LBP,LC XCD,LI CHF,LK LKR,LR LRD,LS LSL,LT EUR,LU EUR,LV EUR," +
    "LY LYD,MA MAD,MC EUR,MD MDL,ME EUR,MF EUR,MG MGA,MH USD,MK MKD,ML XOF,MM MMK,MN MNT,MO MOP,MP USD,MQ EUR," +
    "MR MRU,MS XCD,MT EUR,MU MUR,MV MVR,MW MWK,MX MXN,MY MYR,MZ MZN,NA NAD,NC XPF,NE XOF,NF AUD,NG NGN,NI NIO," +
    "NL EUR,NO NOK,NP NPR,NR AUD,NU NZD,NZ NZD,OM OMR,PA USD,PE PEN,PF XPF,PG PGK,PH PHP,PK PKR,PL PLN,PM EUR," +
    "PN NZD,PR USD,PS ILS,PT EUR,PW USD,PY PYG,QA QAR,RE EUR,RO RON,RS RSD,RU RUB,RW RWF,SA SAR,SB SBD,SC SCR," +
    "SD SDG,SE SEK,SG SGD,SH SHP,SI EUR,SJ NOK,SK EUR,SL SLE,SM EUR,SN XOF,SO SOS,SR SRD,SS SSP,ST STN,SV USD," +
    "SX XCG,SY SYP,SZ SZL,TC USD,TD XAF,TF EUR,TG XOF,TH THB,TJ TJS,TK NZD,TL USD,TM TMT,TN TND,TO TOP,TR TRY," +
    "TT TTD,TV AUD,TW TWD,TZ TZS,UA UAH,UG UGX,UM USD,US USD,UY UYU,UZ UZS,VA EUR,VC XCD,VE VES,VG USD,VI USD," +
    "VN VND,VU VUV,WF XPF,WS WST,YE YER,YT EUR,ZA ZAR,ZM ZMW,ZW ZWG"
  )
    .split(",")
    .map((pair) => pair.split(" ") as [string, string]),
);

/** 여행의 처음 통화. 국내 여행과 모르는 나라는 원이다 */
export function countryCurrency(country: string): string {
  return COUNTRY_CURRENCY.get(country) ?? KRW;
}

/** 은행이 100단위로 알리는 통화. 은행 앱의 숫자를 그대로 옮겨 적게 한다 */
const PER_HUNDRED = new Set(["JPY", "VND", "IDR"]);

/** 환율을 적고 보이는 단위. "JP¥100 = 831.45원"이면 100이다. 문서에는 1단위 값을 쓴다 */
export function rateUnit(currency: string): 1 | 100 {
  return PER_HUNDRED.has(currency) ? 100 : 1;
}

let names: Intl.DisplayNames | null | undefined;

/** 통화의 한국어 이름. 브라우저가 모르면 코드다 */
/** 브라우저가 아직 한국어 이름을 모르는 새 통화. 이름 대신 코드가 나온다 */
const NEW_CURRENCY_NAMES: Readonly<Record<string, string>> = {
  SLE: "시에라리온 리온",
  XCG: "카리브 휠던",
  ZWG: "짐바브웨 골드",
};

export function currencyName(code: string): string {
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(["ko"], { type: "currency" });
    } catch {
      names = null;
    }
  }
  let found: string | undefined;
  try {
    found = names?.of(code);
  } catch {
    found = undefined;
  }
  return found === undefined || found === code
    ? (NEW_CURRENCY_NAMES[code] ?? code)
    : found;
}

export interface CurrencyOption {
  code: string;
  /** `JPY · 일본 엔화`. 좁은 칸에서 잘려도 코드가 보이게 앞에 둔다 */
  label: string;
}

/**
 * 고르는 목록. 여행의 통화, 원, 자주 가는 나라의 통화, 나머지(한국어 이름 순서)다.
 * `keep`은 목록에 없어도 넣을 통화다. 이미 적은 줄의 통화가 그렇다.
 */
export function currencyOptions(
  first: string,
  keep: readonly string[] = [],
): CurrencyOption[] {
  const popular = POPULAR_COUNTRIES.map((country) =>
    countryCurrency(country.code),
  );
  const rest = [...new Set(COUNTRY_CURRENCY.values())].sort((a, b) =>
    currencyName(a).localeCompare(currencyName(b), "ko"),
  );
  return [...new Set([first, KRW, ...keep, ...popular, ...rest])].map(
    (code) => ({ code, label: `${code} · ${currencyName(code)}` }),
  );
}
