// 여행지의 시간대(결정 0095). 오늘 Day, 여행 목록의 D-n, 캘린더 파일의 시각을 이 시간대로 센다.
// React와 DOM을 가져오지 않는 순수 함수다. 시간대와 여름 시간 계산은 브라우저의 Intl에 맡긴다.
import { DOMESTIC, tripCountry } from "./countries";

/** 국내 여행의 시간대 */
export const SEOUL = "Asia/Seoul";

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;

/** 시간대가 여럿인 나라에서 고르는 한 줄 */
export interface ZoneChoice {
  /** IANA 시간대 이름 */
  zone: string;
  /** 고르기 목록의 글. `구역 · 도시, 도시` */
  label: string;
  /** 여행 지역 글에 이 말이 있으면 이 시간대로 짐작한다. 소문자다 */
  keys: readonly string[];
}

const choice = (
  zone: string,
  label: string,
  keys: readonly string[] = [],
): ZoneChoice => ({ zone, label, keys });

/**
 * 시간대가 여럿인 나라. 첫 줄이 기본이다. 한국에서 많이 가는 곳을 앞에 둔다.
 * UTC와의 차이와 여름 시간이 같은 곳은 한 줄로 묶었다. 중국과 우크라이나는 나라가 정한 시간대 하나로 본다.
 */
const CHOICES: Readonly<Record<string, readonly ZoneChoice[]>> = {
  US: [
    choice(
      "America/Los_Angeles",
      "서부 · 로스앤젤레스, 샌프란시스코, 라스베이거스, 시애틀",
      [
        "los angeles",
        "la",
        "hollywood",
        "san francisco",
        "las vegas",
        "vegas",
        "seattle",
        "san diego",
        "california",
        "nevada",
        "yosemite",
        "로스앤젤레스",
        "엘에이",
        "샌프란시스코",
        "라스베이거스",
        "라스베가스",
        "시애틀",
        "샌디에이고",
        "캘리포니아",
        "요세미티",
      ],
    ),
    choice("Pacific/Honolulu", "하와이 · 호놀룰루, 마우이", [
      "hawaii",
      "honolulu",
      "waikiki",
      "maui",
      "oahu",
      "kauai",
      "hilo",
      "kona",
      "하와이",
      "호놀룰루",
      "와이키키",
      "마우이",
      "오아후",
    ]),
    choice(
      "America/New_York",
      "동부 · 뉴욕, 워싱턴 D.C., 보스턴, 마이애미, 올랜도",
      [
        "new york",
        "nyc",
        "manhattan",
        "brooklyn",
        "washington dc",
        "washington d.c.",
        "boston",
        "miami",
        "orlando",
        "philadelphia",
        "atlanta",
        "florida",
        "niagara",
        "뉴욕",
        "맨해튼",
        "워싱턴",
        "보스턴",
        "마이애미",
        "올랜도",
        "필라델피아",
        "애틀랜타",
        "플로리다",
        "나이아가라",
      ],
    ),
    choice("America/Chicago", "중부 · 시카고, 댈러스, 휴스턴, 뉴올리언스", [
      "chicago",
      "dallas",
      "houston",
      "austin",
      "san antonio",
      "new orleans",
      "nashville",
      "memphis",
      "texas",
      "시카고",
      "댈러스",
      "휴스턴",
      "오스틴",
      "뉴올리언스",
      "내슈빌",
      "텍사스",
    ]),
    choice("America/Denver", "산악 · 덴버, 솔트레이크시티, 옐로스톤", [
      "denver",
      "salt lake",
      "yellowstone",
      "colorado",
      "utah",
      "덴버",
      "솔트레이크",
      "옐로스톤",
      "콜로라도",
      "유타",
    ]),
    choice(
      "America/Phoenix",
      "애리조나 · 피닉스, 세도나, 그랜드캐니언 (여름 시간 없음)",
      [
        "phoenix",
        "arizona",
        "sedona",
        "grand canyon",
        "tucson",
        "피닉스",
        "애리조나",
        "세도나",
        "그랜드캐니언",
        "그랜드 캐니언",
      ],
    ),
    choice("America/Anchorage", "알래스카 · 앵커리지, 페어뱅크스", [
      "alaska",
      "anchorage",
      "fairbanks",
      "juneau",
      "알래스카",
      "앵커리지",
      "페어뱅크스",
    ]),
    choice("America/Adak", "알류샨 열도 · 에이댁", ["adak", "aleutian"]),
  ],
  CA: [
    choice("America/Vancouver", "태평양 · 밴쿠버, 빅토리아, 휘슬러", [
      "vancouver",
      "victoria",
      "whistler",
      "british columbia",
      "밴쿠버",
      "빅토리아",
      "휘슬러",
    ]),
    choice("America/Toronto", "동부 · 토론토, 몬트리올, 오타와, 퀘벡", [
      "toronto",
      "montreal",
      "montréal",
      "ottawa",
      "quebec",
      "québec",
      "niagara",
      "ontario",
      "토론토",
      "몬트리올",
      "오타와",
      "퀘벡",
      "나이아가라",
    ]),
    choice("America/Edmonton", "산악 · 캘거리, 밴프, 재스퍼, 옐로나이프", [
      "calgary",
      "banff",
      "jasper",
      "lake louise",
      "edmonton",
      "alberta",
      "yellowknife",
      "캘거리",
      "밴프",
      "재스퍼",
      "에드먼턴",
      "옐로나이프",
    ]),
    choice("America/Winnipeg", "중부 · 위니펙, 처칠", [
      "winnipeg",
      "manitoba",
      "churchill",
      "위니펙",
    ]),
    choice("America/Regina", "서스캐처원 · 리자이나 (여름 시간 없음)", [
      "regina",
      "saskatoon",
      "saskatchewan",
    ]),
    choice("America/Halifax", "대서양 · 핼리팩스, 프린스에드워드섬", [
      "halifax",
      "nova scotia",
      "prince edward",
      "charlottetown",
      "new brunswick",
      "핼리팩스",
      "프린스에드워드",
    ]),
    choice("America/St_Johns", "뉴펀들랜드 · 세인트존스", [
      "newfoundland",
      "st. john's",
      "st john's",
      "뉴펀들랜드",
    ]),
    choice("America/Whitehorse", "유콘 · 화이트호스, 도슨시티", [
      "yukon",
      "whitehorse",
      "dawson city",
      "유콘",
      "화이트호스",
    ]),
  ],
  AU: [
    choice("Australia/Sydney", "동부 · 시드니, 멜버른, 캔버라, 호바트", [
      "sydney",
      "melbourne",
      "canberra",
      "hobart",
      "tasmania",
      "blue mountains",
      "시드니",
      "멜버른",
      "캔버라",
      "호바트",
      "태즈메이니아",
    ]),
    choice(
      "Australia/Brisbane",
      "퀸즐랜드 · 브리즈번, 골드코스트, 케언스 (여름 시간 없음)",
      [
        "brisbane",
        "gold coast",
        "cairns",
        "queensland",
        "sunshine coast",
        "whitsunday",
        "브리즈번",
        "골드코스트",
        "케언스",
        "퀸즐랜드",
      ],
    ),
    choice("Australia/Perth", "서부 · 퍼스", [
      "perth",
      "western australia",
      "fremantle",
      "broome",
      "퍼스",
    ]),
    choice("Australia/Adelaide", "남부 · 애들레이드", [
      "adelaide",
      "south australia",
      "kangaroo island",
      "애들레이드",
    ]),
    choice("Australia/Darwin", "북부 · 다윈, 울루루 (여름 시간 없음)", [
      "darwin",
      "uluru",
      "ayers rock",
      "alice springs",
      "northern territory",
      "다윈",
      "울루루",
      "앨리스스프링스",
    ]),
    choice("Australia/Lord_Howe", "로드하우섬", ["lord howe"]),
  ],
  RU: [
    choice("Europe/Moscow", "모스크바 · 모스크바, 상트페테르부르크", [
      "moscow",
      "petersburg",
      "모스크바",
      "페테르부르크",
    ]),
    choice("Asia/Vladivostok", "블라디보스토크 · 블라디보스토크, 하바롭스크", [
      "vladivostok",
      "khabarovsk",
      "블라디보스토크",
      "블라디보스톡",
      "하바롭스크",
    ]),
    choice("Asia/Irkutsk", "이르쿠츠크 · 이르쿠츠크, 바이칼호", [
      "irkutsk",
      "baikal",
      "listvyanka",
      "olkhon",
      "이르쿠츠크",
      "바이칼",
    ]),
    choice("Asia/Sakhalin", "사할린 · 유즈노사할린스크, 마가단", [
      "sakhalin",
      "yuzhno",
      "magadan",
      "사할린",
    ]),
    choice("Europe/Kaliningrad", "칼리닌그라드", ["kaliningrad"]),
    choice("Europe/Samara", "사마라", ["samara", "saratov", "ulyanovsk"]),
    choice("Asia/Yekaterinburg", "예카테린부르크", [
      "yekaterinburg",
      "ekaterinburg",
      "예카테린부르크",
    ]),
    choice("Asia/Omsk", "옴스크", ["omsk"]),
    choice("Asia/Novosibirsk", "노보시비르스크 · 크라스노야르스크", [
      "novosibirsk",
      "krasnoyarsk",
      "tomsk",
      "barnaul",
    ]),
    choice("Asia/Yakutsk", "야쿠츠크", ["yakutsk", "chita"]),
    choice("Asia/Kamchatka", "캄차카", [
      "kamchatka",
      "petropavlovsk",
      "anadyr",
    ]),
  ],
  BR: [
    choice(
      "America/Sao_Paulo",
      "브라질리아 · 상파울루, 리우데자네이루, 브라질리아, 이구아수",
      [
        "sao paulo",
        "são paulo",
        "rio",
        "rio de janeiro",
        "brasilia",
        "brasília",
        "salvador",
        "iguazu",
        "iguaçu",
        "iguacu",
        "florianopolis",
        "florianópolis",
        "recife",
        "상파울루",
        "리우",
        "브라질리아",
        "이구아수",
        "살바도르",
      ],
    ),
    choice("America/Manaus", "아마존 · 마나우스, 쿠이아바", [
      "manaus",
      "amazon",
      "amazonas",
      "cuiaba",
      "cuiabá",
      "pantanal",
      "마나우스",
      "아마존",
    ]),
    choice("America/Rio_Branco", "아크리 · 히우브랑쿠", ["rio branco", "acre"]),
    choice("America/Noronha", "페르난두지노로냐", ["noronha"]),
  ],
  MX: [
    choice(
      "America/Mexico_City",
      "중부 · 멕시코시티, 과달라하라, 오악사카, 메리다",
      [
        "mexico city",
        "ciudad de mexico",
        "ciudad de méxico",
        "cdmx",
        "guadalajara",
        "oaxaca",
        "merida",
        "mérida",
        "monterrey",
        "puebla",
        "guanajuato",
        "puerto vallarta",
        "멕시코시티",
        "과달라하라",
        "오악사카",
        "메리다",
      ],
    ),
    choice(
      "America/Cancun",
      "킨타나로오 · 칸쿤, 툴룸, 플라야델카르멘 (여름 시간 없음)",
      [
        "cancun",
        "cancún",
        "tulum",
        "playa del carmen",
        "cozumel",
        "quintana roo",
        "riviera maya",
        "칸쿤",
        "툴룸",
        "코수멜",
      ],
    ),
    choice("America/Mazatlan", "태평양 · 로스카보스, 라파스, 마사틀란", [
      "los cabos",
      "cabo",
      "cabo san lucas",
      "la paz",
      "mazatlan",
      "mazatlán",
      "baja california sur",
      "로스카보스",
    ]),
    choice("America/Tijuana", "바하칼리포르니아 · 티후아나, 엔세나다", [
      "tijuana",
      "ensenada",
      "mexicali",
      "baja california",
      "티후아나",
    ]),
  ],
  ID: [
    choice("Asia/Makassar", "중부 · 발리, 롬복, 코모도", [
      "bali",
      "denpasar",
      "ubud",
      "kuta",
      "seminyak",
      "nusa dua",
      "lombok",
      "gili",
      "labuan bajo",
      "komodo",
      "makassar",
      "sulawesi",
      "발리",
      "우붓",
      "롬복",
      "코모도",
      "라부안바조",
    ]),
    choice("Asia/Jakarta", "서부 · 자카르타, 족자카르타, 반둥, 바탐", [
      "jakarta",
      "yogyakarta",
      "jogja",
      "bandung",
      "surabaya",
      "java",
      "sumatra",
      "medan",
      "batam",
      "bintan",
      "자카르타",
      "족자카르타",
      "욕야카르타",
      "반둥",
      "수라바야",
      "바탐",
      "빈탄",
    ]),
    choice("Asia/Jayapura", "동부 · 파푸아, 라자암팟", [
      "papua",
      "jayapura",
      "raja ampat",
      "sorong",
      "파푸아",
      "라자암팟",
    ]),
  ],
  NZ: [
    choice("Pacific/Auckland", "본토 · 오클랜드, 퀸스타운, 크라이스트처치", [
      "auckland",
      "queenstown",
      "christchurch",
      "wellington",
      "rotorua",
      "오클랜드",
      "퀸스타운",
      "크라이스트처치",
      "웰링턴",
      "로토루아",
    ]),
    choice("Pacific/Chatham", "채텀 제도", ["chatham"]),
  ],
  ES: [
    choice("Europe/Madrid", "본토 · 마드리드, 바르셀로나, 세비야", [
      "madrid",
      "barcelona",
      "seville",
      "sevilla",
      "granada",
      "valencia",
      "malaga",
      "málaga",
      "ibiza",
      "mallorca",
      "bilbao",
      "마드리드",
      "바르셀로나",
      "세비야",
      "그라나다",
      "발렌시아",
      "말라가",
      "이비사",
      "마요르카",
    ]),
    choice("Atlantic/Canary", "카나리아 제도 · 테네리페, 그란카나리아", [
      "canary",
      "canarias",
      "tenerife",
      "gran canaria",
      "lanzarote",
      "fuerteventura",
      "카나리아",
      "테네리페",
    ]),
  ],
  PT: [
    choice("Europe/Lisbon", "본토 · 리스본, 포르투, 마데이라", [
      "lisbon",
      "lisboa",
      "porto",
      "sintra",
      "algarve",
      "madeira",
      "funchal",
      "리스본",
      "포르투",
      "신트라",
      "마데이라",
    ]),
    choice("Atlantic/Azores", "아소르스 제도", [
      "azores",
      "açores",
      "ponta delgada",
      "아소르스",
    ]),
  ],
  CL: [
    choice("America/Santiago", "본토 · 산티아고, 발파라이소, 아타카마", [
      "santiago",
      "valparaiso",
      "valparaíso",
      "atacama",
      "산티아고",
      "아타카마",
    ]),
    choice(
      "America/Punta_Arenas",
      "마가야네스 · 푼타아레나스, 토레스델파이네",
      [
        "punta arenas",
        "torres del paine",
        "puerto natales",
        "patagonia",
        "magallanes",
        "파타고니아",
        "토레스델파이네",
      ],
    ),
    choice("Pacific/Easter", "이스터섬", [
      "easter island",
      "rapa nui",
      "이스터",
    ]),
  ],
  EC: [
    choice("America/Guayaquil", "본토 · 키토, 과야킬", [
      "quito",
      "guayaquil",
      "cuenca",
      "키토",
    ]),
    choice("Pacific/Galapagos", "갈라파고스", [
      "galapagos",
      "galápagos",
      "갈라파고스",
    ]),
  ],
  PF: [
    choice("Pacific/Tahiti", "타히티 · 파페에테, 보라보라, 모레아", [
      "tahiti",
      "papeete",
      "bora bora",
      "moorea",
      "타히티",
      "보라보라",
    ]),
    choice("Pacific/Marquesas", "마르키즈 제도", ["marquesas", "nuku hiva"]),
    choice("Pacific/Gambier", "감비에 제도", ["gambier"]),
  ],
  MN: [
    choice("Asia/Ulaanbaatar", "울란바토르 · 몽골 대부분", [
      "ulaanbaatar",
      "ulan bator",
      "울란바토르",
    ]),
    choice("Asia/Hovd", "서부 · 호브드, 올기", [
      "hovd",
      "khovd",
      "olgii",
      "ölgii",
    ]),
  ],
  CD: [
    choice("Africa/Kinshasa", "서부 · 킨샤사", ["kinshasa"]),
    choice("Africa/Lubumbashi", "동부 · 루붐바시, 고마", [
      "lubumbashi",
      "goma",
      "bukavu",
    ]),
  ],
  PG: [
    choice("Pacific/Port_Moresby", "포트모르즈비 · 대부분", ["port moresby"]),
    choice("Pacific/Bougainville", "부건빌", ["bougainville"]),
  ],
  FM: [
    choice("Pacific/Pohnpei", "폰페이 · 코스라에", ["pohnpei", "kosrae"]),
    choice("Pacific/Chuuk", "추크 · 야프", ["chuuk", "yap"]),
  ],
  KI: [
    choice("Pacific/Tarawa", "길버트 제도 · 타라와", ["tarawa"]),
    choice("Pacific/Kiritimati", "라인 제도 · 키리티마티", [
      "kiritimati",
      "christmas island",
    ]),
    choice("Pacific/Enderbury", "피닉스 제도 · 캔턴", ["kanton", "canton"]),
  ],
  GL: [
    choice("America/Godthab", "서부 · 누크, 일룰리사트", [
      "nuuk",
      "ilulissat",
      "kangerlussuaq",
      "누크",
    ]),
    choice("America/Danmarkshavn", "단마르크스하운", ["danmarkshavn"]),
    choice("America/Thule", "피투피크(툴레)", ["thule", "pituffik"]),
  ],
  UM: [
    choice("Pacific/Midway", "미드웨이", ["midway"]),
    choice("Pacific/Wake", "웨이크섬", ["wake"]),
  ],
  AQ: [
    choice("Antarctica/McMurdo", "로스해 · 장보고 기지, 맥머도", [
      "mcmurdo",
      "jang bogo",
      "장보고",
    ]),
    choice("Antarctica/Palmer", "남극반도 · 세종 기지", [
      "king george",
      "sejong",
      "세종",
    ]),
  ],
};

/** 시간대가 하나인 나라. 이름은 브라우저(ICU)가 오래전부터 아는 것을 쓴다 */
const SINGLE = new Map(
  (
    "AD:Europe/Andorra AE:Asia/Dubai AF:Asia/Kabul AG:America/Antigua AI:America/Anguilla " +
    "AL:Europe/Tirane AM:Asia/Yerevan AO:Africa/Luanda AR:America/Buenos_Aires " +
    "AS:Pacific/Pago_Pago AT:Europe/Vienna AW:America/Aruba AX:Europe/Mariehamn AZ:Asia/Baku " +
    "BA:Europe/Sarajevo BB:America/Barbados BD:Asia/Dhaka BE:Europe/Brussels " +
    "BF:Africa/Ouagadougou BG:Europe/Sofia BH:Asia/Bahrain BI:Africa/Bujumbura " +
    "BJ:Africa/Porto-Novo BL:America/St_Barthelemy BM:Atlantic/Bermuda BN:Asia/Brunei " +
    "BO:America/La_Paz BQ:America/Kralendijk BS:America/Nassau BT:Asia/Thimphu BV:UTC " +
    "BW:Africa/Gaborone BY:Europe/Minsk BZ:America/Belize CC:Indian/Cocos CF:Africa/Bangui " +
    "CG:Africa/Brazzaville CH:Europe/Zurich CI:Africa/Abidjan CK:Pacific/Rarotonga " +
    "CM:Africa/Douala CN:Asia/Shanghai CO:America/Bogota CR:America/Costa_Rica " +
    "CU:America/Havana CV:Atlantic/Cape_Verde CW:America/Curacao CX:Indian/Christmas " +
    "CY:Asia/Nicosia CZ:Europe/Prague DE:Europe/Berlin DJ:Africa/Djibouti DK:Europe/Copenhagen " +
    "DM:America/Dominica DO:America/Santo_Domingo DZ:Africa/Algiers EE:Europe/Tallinn " +
    "EG:Africa/Cairo EH:Africa/El_Aaiun ER:Africa/Asmera ET:Africa/Addis_Ababa " +
    "FI:Europe/Helsinki FJ:Pacific/Fiji FK:Atlantic/Stanley FO:Atlantic/Faeroe FR:Europe/Paris " +
    "GA:Africa/Libreville GB:Europe/London GD:America/Grenada GE:Asia/Tbilisi " +
    "GF:America/Cayenne GG:Europe/Guernsey GH:Africa/Accra GI:Europe/Gibraltar " +
    "GM:Africa/Banjul GN:Africa/Conakry GP:America/Guadeloupe GQ:Africa/Malabo " +
    "GR:Europe/Athens GS:Atlantic/South_Georgia GT:America/Guatemala GU:Pacific/Guam " +
    "GW:Africa/Bissau GY:America/Guyana HK:Asia/Hong_Kong HM:Indian/Kerguelen " +
    "HN:America/Tegucigalpa HR:Europe/Zagreb HT:America/Port-au-Prince HU:Europe/Budapest " +
    "IE:Europe/Dublin IL:Asia/Jerusalem IM:Europe/Isle_of_Man IN:Asia/Calcutta " +
    "IO:Indian/Chagos IQ:Asia/Baghdad IR:Asia/Tehran IS:Atlantic/Reykjavik IT:Europe/Rome " +
    "JE:Europe/Jersey JM:America/Jamaica JO:Asia/Amman JP:Asia/Tokyo KE:Africa/Nairobi " +
    "KG:Asia/Bishkek KH:Asia/Phnom_Penh KM:Indian/Comoro KN:America/St_Kitts KP:Asia/Pyongyang " +
    "KR:Asia/Seoul KW:Asia/Kuwait KY:America/Cayman KZ:Asia/Almaty LA:Asia/Vientiane " +
    "LB:Asia/Beirut LC:America/St_Lucia LI:Europe/Vaduz LK:Asia/Colombo LR:Africa/Monrovia " +
    "LS:Africa/Maseru LT:Europe/Vilnius LU:Europe/Luxembourg LV:Europe/Riga LY:Africa/Tripoli " +
    "MA:Africa/Casablanca MC:Europe/Monaco MD:Europe/Chisinau ME:Europe/Podgorica " +
    "MF:America/Marigot MG:Indian/Antananarivo MH:Pacific/Majuro MK:Europe/Skopje " +
    "ML:Africa/Bamako MM:Asia/Rangoon MO:Asia/Macau MP:Pacific/Saipan MQ:America/Martinique " +
    "MR:Africa/Nouakchott MS:America/Montserrat MT:Europe/Malta MU:Indian/Mauritius " +
    "MV:Indian/Maldives MW:Africa/Blantyre MY:Asia/Kuala_Lumpur MZ:Africa/Maputo " +
    "NA:Africa/Windhoek NC:Pacific/Noumea NE:Africa/Niamey NF:Pacific/Norfolk NG:Africa/Lagos " +
    "NI:America/Managua NL:Europe/Amsterdam NO:Europe/Oslo NP:Asia/Katmandu NR:Pacific/Nauru " +
    "NU:Pacific/Niue OM:Asia/Muscat PA:America/Panama PE:America/Lima PH:Asia/Manila " +
    "PK:Asia/Karachi PL:Europe/Warsaw PM:America/Miquelon PN:Pacific/Pitcairn " +
    "PR:America/Puerto_Rico PS:Asia/Hebron PW:Pacific/Palau PY:America/Asuncion QA:Asia/Qatar " +
    "RE:Indian/Reunion RO:Europe/Bucharest RS:Europe/Belgrade RW:Africa/Kigali SA:Asia/Riyadh " +
    "SB:Pacific/Guadalcanal SC:Indian/Mahe SD:Africa/Khartoum SE:Europe/Stockholm " +
    "SG:Asia/Singapore SH:Atlantic/St_Helena SI:Europe/Ljubljana SJ:Arctic/Longyearbyen " +
    "SK:Europe/Bratislava SL:Africa/Freetown SM:Europe/San_Marino SN:Africa/Dakar " +
    "SO:Africa/Mogadishu SR:America/Paramaribo SS:Africa/Juba ST:Africa/Sao_Tome " +
    "SV:America/El_Salvador SX:America/Lower_Princes SY:Asia/Damascus SZ:Africa/Mbabane " +
    "TC:America/Grand_Turk TD:Africa/Ndjamena TF:Indian/Kerguelen TG:Africa/Lome " +
    "TH:Asia/Bangkok TJ:Asia/Dushanbe TK:Pacific/Fakaofo TL:Asia/Dili TM:Asia/Ashgabat " +
    "TN:Africa/Tunis TO:Pacific/Tongatapu TR:Europe/Istanbul TT:America/Port_of_Spain " +
    "TV:Pacific/Funafuti TW:Asia/Taipei TZ:Africa/Dar_es_Salaam UA:Europe/Kiev " +
    "UG:Africa/Kampala UY:America/Montevideo UZ:Asia/Tashkent VA:Europe/Vatican " +
    "VC:America/St_Vincent VE:America/Caracas VG:America/Tortola VI:America/St_Thomas " +
    "VN:Asia/Saigon VU:Pacific/Efate WF:Pacific/Wallis WS:Pacific/Apia YE:Asia/Aden " +
    "YT:Indian/Mayotte ZA:Africa/Johannesburg ZM:Africa/Lusaka ZW:Africa/Harare"
  )
    .split(" ")
    .map((pair) => pair.split(":") as [string, string]),
);

/** 시간대가 여럿인 나라면 고를 목록, 하나뿐이면 null이다 */
export function zoneChoices(country: string): readonly ZoneChoice[] | null {
  return CHOICES[country] ?? null;
}

/** 나라의 기본 시간대. 여럿이면 목록의 첫 줄이다. 모르는 나라는 서울이다 */
export function countryZone(country: string): string {
  return CHOICES[country]?.[0]?.zone ?? SINGLE.get(country) ?? SEOUL;
}

/** 그 나라에서 고를 수 있는 시간대인가 */
export function isZoneOf(country: string, zone: string): boolean {
  const choices = zoneChoices(country);
  return choices
    ? choices.some((c) => c.zone === zone)
    : zone === countryZone(country);
}

const LETTER = /[\p{L}\p{N}]/u;

/** 글에 그 말이 있나. 영어 말은 낱말로만 찾는다. "la"가 "Atlanta" 안에서 걸리지 않게 한다 */
function mentions(text: string, key: string): boolean {
  if (!/[a-z]/.test(key)) {
    return text.includes(key);
  }
  for (let at = text.indexOf(key); at >= 0; at = text.indexOf(key, at + 1)) {
    const before = text[at - 1];
    const after = text[at + key.length];
    if (
      (before === undefined || !LETTER.test(before)) &&
      (after === undefined || !LETTER.test(after))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 여행 지역 글로 짐작한 시간대. 시간대가 여럿인 나라에서만 짐작한다.
 * 가장 긴 말이 걸린 줄을 고른다("rio branco"가 "rio"보다 먼저다). 아무것도 걸리지 않으면 나라의 기본이다.
 */
export function guessZone(country: string, region: string): string {
  const choices = zoneChoices(country);
  if (!choices) {
    return countryZone(country);
  }
  const text = region.normalize("NFC").toLowerCase();
  let best = choices[0]?.zone ?? countryZone(country);
  let bestLength = 0;
  for (const c of choices) {
    for (const key of c.keys) {
      if (key.length > bestLength && mentions(text, key)) {
        best = c.zone;
        bestLength = key.length;
      }
    }
  }
  return best;
}

/** 시간대를 셀 때 보는 여행의 값 */
export interface ZonedTrip {
  country?: string | undefined;
  region?: string | undefined;
  /** 여행 설정에서 고른 시간대. 고른 적이 없으면 없다 */
  timeZone?: string | null | undefined;
}

/**
 * 여행의 시간대. 국내는 서울이다.
 * 고른 시간대가 그 나라 것이면 그것을, 아니면 지역 글로 짐작한다. 시간대가 하나인 나라는 그 시간대다.
 */
export function tripTimeZone(trip: ZonedTrip): string {
  const country = tripCountry(trip);
  if (country === DOMESTIC) {
    return SEOUL;
  }
  if (trip.timeZone && isZoneOf(country, trip.timeZone)) {
    return trip.timeZone;
  }
  return guessZone(country, trip.region ?? "");
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

/** 그 시간대의 벽시계를 읽는 도구. 이 브라우저가 모르는 시간대면 null이다 */
function formatter(zone: string): Intl.DateTimeFormat | null {
  let found = formatters.get(zone);
  if (found === undefined) {
    try {
      found = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      found = null;
    }
    formatters.set(zone, found);
  }
  return found;
}

/** 이 브라우저가 아는 시간대인가 */
export function isKnownZone(zone: string): boolean {
  return formatter(zone) !== null;
}

interface Wall {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/**
 * 그 시각에 그 시간대의 벽시계가 가리키는 값.
 * 이 브라우저가 모르는 시간대면 서울로 센다. 나라 목록의 이름은 오래된 브라우저도 안다.
 */
function wall(ms: number, zone: string): Wall {
  const format = formatter(zone) ?? formatter(SEOUL);
  const parts = format?.formatToParts(ms) ?? [];
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    // 오래된 엔진은 자정을 24시로 쓴다.
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  };
}

const two = (n: number) => String(n).padStart(2, "0");

/** 그 시각 그 시간대의 날짜. `2027-01-10` 꼴이다 */
export function zonedDate(ms: number, zone: string): string {
  const w = wall(ms, zone);
  return `${String(w.year).padStart(4, "0")}-${two(w.month)}-${two(w.day)}`;
}

/** 그 시각 그 시간대에서 자정부터 센 분 */
export function zonedMinutes(ms: number, zone: string): number {
  const w = wall(ms, zone);
  return w.hour * 60 + w.minute;
}

/** 그 시각 그 시간대가 UTC보다 빠른 분. 서울은 540, 여름의 파리는 120이다 */
export function zoneOffset(ms: number, zone: string): number {
  const w = wall(ms, zone);
  const seconds = Math.floor(ms / 1000) * 1000;
  const asUtc = Date.UTC(
    w.year,
    w.month - 1,
    w.day,
    w.hour,
    w.minute,
    w.second,
  );
  return Math.round((asUtc - seconds) / MINUTE_MS);
}

/**
 * 그 시간대에서 다음 날이 시작될 때까지 남은 밀리초. 0보다 크다.
 * 여름 시간이 바뀌는 날은 23시간이나 25시간이다. 자정이 없는 날(자정에 시계를 1시로 당기는 곳)은 1시에 바뀐다.
 */
export function msUntilNextDay(ms: number, zone: string): number {
  const w = wall(ms, zone);
  const today = zonedDate(ms, zone);
  const sinceMidnight =
    ((w.hour * 60 + w.minute) * 60 + w.second) * 1000 + (ms % 1000);
  // 벽시계로 하루가 남은 만큼 간 때. 그사이 시계가 바뀌었으면 바뀐 만큼 당기거나 민다.
  const plain = ms + DAY_MS - sinceMidnight;
  const shift = (zoneOffset(plain, zone) - zoneOffset(ms, zone)) * MINUTE_MS;
  const shifted = plain - shift;
  const at =
    shift !== 0 && shifted > ms && zonedDate(shifted, zone) !== today
      ? shifted
      : plain;
  return Math.max(1, at - ms);
}

/** 시간대가 바뀐 때 하나. 그때부터 `offset`(분)이다 */
export interface ZoneChange {
  /** 바뀐 때(밀리초) */
  at: number;
  /** 바뀌기 전 UTC보다 빠른 분 */
  from: number;
  /** 바뀐 뒤 UTC보다 빠른 분 */
  to: number;
}

/** 이 간격으로 훑어 시계가 바뀐 곳을 찾는다. 한 번 바꾼 시계를 이보다 빨리 되돌리는 곳은 없다 */
const SCAN_MS = 6 * 3_600_000;

/** `from`과 `to` 사이에 그 시간대의 시계가 바뀐 때. 여름 시간의 시작과 끝이다. 분 단위로 찾는다 */
export function zoneChanges(
  zone: string,
  from: number,
  to: number,
): ZoneChange[] {
  const changes: ZoneChange[] = [];
  let before = from;
  let offset = zoneOffset(before, zone);
  while (before < to) {
    const after = Math.min(before + SCAN_MS, to);
    const next = zoneOffset(after, zone);
    if (next !== offset) {
      // before는 앞의 시계, after는 바뀐 시계다. 그 사이를 반씩 좁힌다.
      let lo = before;
      let hi = after;
      while (hi - lo > MINUTE_MS) {
        const mid = lo + Math.floor((hi - lo) / 2 / MINUTE_MS) * MINUTE_MS;
        if (zoneOffset(mid, zone) === offset) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      changes.push({ at: hi, from: offset, to: next });
      offset = next;
    }
    before = after;
  }
  return changes;
}

/** `+0900`, `-0430`, `+0545` */
export function offsetText(minutes: number): string {
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${two(Math.floor(abs / 60))}${two(abs % 60)}`;
}

/** 이 기기가 UTC보다 빠른 분. 화면이 부를 때 넘긴다. 테스트는 값을 넣는다 */
export function deviceOffset(ms: number): number {
  return -new Date(ms).getTimezoneOffset();
}

/**
 * 오늘 모드에 붙이는 여행지의 지금 시각. `현지 09:30`이다.
 * 이 기기의 시계와 여행지의 시계가 같으면 null이다. 이름이 다른 시간대여도 지금 시각이 같으면 같다.
 */
export function localTimeNote(
  ms: number,
  zone: string,
  device: number,
): string | null {
  if (zoneOffset(ms, zone) === device) {
    return null;
  }
  const minutes = zonedMinutes(ms, zone);
  return `현지 ${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}
