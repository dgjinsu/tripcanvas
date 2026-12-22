// 견본 여행의 내용(결정 0068). 부산 2박 3일이고 소개 장면은 숙소 고르기다.
// 장소는 널리 알려진 공공 장소만 쓴다. 숙소와 식당과 사람은 지어냈다.
// 핀은 모두 직접 핀이라 장소 검색이 없어도 자리와 이름이 나온다. 좌표는 손으로 적은 어림값이다.
import type * as Y from "yjs";
import type { Participant, Trip } from "../api/endpoints";
import { addComment } from "../collab/comments";
import { mentionToken } from "../collab/mentions";
import {
  addPackingItem,
  setPacked,
  setPackingAssignee,
} from "../collab/packing";
import {
  createDroppedPin,
  deletePin,
  setPinMemo,
  setPinPrice,
  type Category,
} from "../collab/pins";
import { confirmPin } from "../collab/route";
import { setDayStart, setPinArriveAt, setPinStay } from "../collab/schedule";
import { createSlot, setSlotPick } from "../collab/slots";
import { vote } from "../collab/votes";
import type { LatLng } from "../geo/latLng";
import { addDays, parseDate } from "../trip/days";
import { SEOUL, zonedDate } from "../trip/timeZones";

/** 여는 날에서 이만큼 지난 뒤의 첫 토요일에 떠난다. 오늘 모드가 켜지지 않게 늘 앞날이다 */
const DAYS_AHEAD = 21;
const SATURDAY = 6;

/** 나는 초대받은 사람이다. 초대 링크는 견본에 없다. 나머지는 지어낸 사람이라 이름에 "(견본)"을 붙인다 */
export const ME = "demo-me";
const MINJI = "demo-minji";
const JUNHO = "demo-junho";
const SEOYEON = "demo-seoyeon";

/** 커서가 보이는 친구 */
export const DEMO_FRIEND: Participant = {
  id: MINJI,
  nickname: "민지(견본)",
  color: "#DB2777",
  owner: true,
};

export const DEMO_PARTICIPANTS: Participant[] = [
  DEMO_FRIEND,
  { id: ME, nickname: "여행자", color: "#2563EB", owner: false },
  { id: JUNHO, nickname: "준호(견본)", color: "#047857", owner: false },
  { id: SEOYEON, nickname: "서연(견본)", color: "#B45309", owner: false },
];

/** 연 때(`now`)를 기준으로 정한 여행 정보 */
export function demoTrip(now: number): Trip {
  const earliest = addDays(zonedDate(now, SEOUL), DAYS_AHEAD);
  const weekday = new Date(parseDate(earliest) ?? now).getUTCDay();
  const startDate = addDays(earliest, (SATURDAY - weekday + 7) % 7);
  return {
    id: "demo",
    title: "부산 2박 3일",
    startDate,
    endDate: addDays(startDate, 2),
    region: "부산",
  };
}

/** 견본을 채운 변경의 출처. 되돌리기에 담기지 않는다 */
const DEMO_ORIGIN = "demo";
/** 견본의 첫 변경을 이만큼 앞에 둔다. 한 번 쓸 때마다 STEP_MS씩 뒤로 간다 */
const WRITTEN_BEFORE_MS = 3 * 86_400_000;
const STEP_MS = 20 * 60_000;

const at = (hour: number, minute = 0) => hour * 60 + minute;

interface DemoLodging {
  name: string;
  position: LatLng;
  price: number;
  memo: string;
  by: string;
  votes: string[];
}

// 1등이 동점이다. 내가 한 표를 넣으면 바로 정할 수 있다. 동쪽부터 적는다.
const LODGINGS: DemoLodging[] = [
  {
    name: "해운대 파도소리 하우스",
    position: { lat: 35.1612, lng: 129.1637 },
    price: 190_000,
    memo: "조식 포함. 해변까지 걸어서 3분",
    by: SEOYEON,
    votes: [SEOYEON, MINJI],
  },
  {
    name: "광안리 달빛창가 스테이",
    position: { lat: 35.1549, lng: 129.1212 },
    price: 140_000,
    memo: "바다 보이는 방. 체크인 15시",
    by: MINJI,
    votes: [MINJI, JUNHO],
  },
  {
    name: "서면 골목집 게스트하우스",
    position: { lat: 35.1561, lng: 129.0622 },
    price: 90_000,
    memo: "어디든 가기 편함",
    by: JUNHO,
    votes: [JUNHO],
  },
  {
    name: "남포동 등대방",
    position: { lat: 35.0991, lng: 129.0317 },
    price: 60_000,
    memo: "4인실. 화장실은 같이 씀",
    by: JUNHO,
    votes: [],
  },
];

export interface DemoSeed {
  /** 숙소 후보의 핀. 가짜 친구의 커서가 이 차례로 돌아본다 */
  lodgings: { pinId: string; position: LatLng }[];
  /** 이 시각까지의 일은 새 소식에서 본 것으로 친다. 그 뒤에 쓴 부른 댓글만 새 소식이다 */
  seenUntil: number;
}

/** 빈 여행 문서에 견본을 채운다. 쓰기는 모두 `collab/`의 함수로 한다 */
export function seedDemo(doc: Y.Doc, now: number): DemoSeed {
  let clock = now - WRITTEN_BEFORE_MS;
  const tick = () => (clock += STEP_MS);
  const by = (participantId: string) => ({
    participantId,
    origin: DEMO_ORIGIN,
    now: tick,
  });
  const voteAll = (pinId: string, voters: readonly string[]) => {
    for (const voter of voters) {
      vote(doc, pinId, voter, DEMO_ORIGIN, tick);
    }
  };
  const addPin = (
    name: string,
    category: Category,
    lat: number,
    lng: number,
    who: string,
    voters: readonly string[] = [],
  ) => {
    const pinId = createDroppedPin(
      doc,
      { name, category, position: { lat, lng } },
      by(who),
    );
    voteAll(pinId, voters);
    return pinId;
  };
  const plan = (
    pinId: string,
    day: number,
    times: { arriveAt?: number; stay?: number },
  ) => {
    confirmPin(doc, pinId, day, by(MINJI));
    setTimes(pinId, times);
  };
  const setTimes = (
    pinId: string,
    { arriveAt, stay }: { arriveAt?: number; stay?: number },
  ) => {
    setPinArriveAt(doc, pinId, arriveAt ?? null, DEMO_ORIGIN);
    setPinStay(doc, pinId, stay ?? null, DEMO_ORIGIN);
  };
  const comment = (pinId: string, who: string, text: string) =>
    addComment(doc, pinId, text, { participantId: who, now: tick });

  // Day 1
  plan(addPin("부산역", "transport", 35.1151, 129.0415, MINJI), 1, {
    arriveAt: at(11),
    stay: 20,
  });
  const lunch = createSlot(doc, { title: "점심 밥집", day: 1 }, by(JUNHO));
  setTimes(lunch, { arriveAt: at(12), stay: 60 });
  const gamcheon = addPin("감천문화마을", "sight", 35.0975, 129.0106, SEOYEON, [
    MINJI,
    SEOYEON,
    ME,
  ]);
  plan(gamcheon, 1, { arriveAt: at(14), stay: 90 });
  plan(addPin("자갈치시장", "food", 35.0967, 129.0305, JUNHO), 1, {
    stay: 60,
  });

  // Day 2
  setDayStart(doc, 2, at(10), DEMO_ORIGIN);
  plan(addPin("동백섬", "sight", 35.1534, 129.1523, MINJI), 2, { stay: 60 });
  plan(addPin("해운대해수욕장", "sight", 35.1586, 129.1604, MINJI), 2, {
    stay: 120,
  });
  const gwangalli = addPin("광안리해수욕장", "sight", 35.1532, 129.1187, JUNHO);
  plan(gwangalli, 2, { arriveAt: at(19), stay: 60 });
  setPinMemo(doc, gwangalli, "해 지고 나서 다리 불빛 보기", DEMO_ORIGIN);

  // Day 3
  plan(addPin("흰여울문화마을", "sight", 35.0786, 129.0451, SEOYEON), 3, {
    arriveAt: at(10, 30),
    stay: 90,
  });
  plan(addPin("국제시장", "food", 35.1012, 129.0279, JUNHO), 3, {
    arriveAt: at(13),
    stay: 60,
  });

  // 점심 자리의 후보. 식당은 지어냈다.
  const diners = [
    addPin("파란대문 돼지국밥", "food", 35.1176, 129.0388, JUNHO, [
      JUNHO,
      SEOYEON,
    ]),
    addPin("세모네모 밀면", "food", 35.1134, 129.0372, MINJI, [MINJI]),
    addPin("고래등 어묵식당", "food", 35.1122, 129.0398, SEOYEON),
  ];
  for (const diner of diners) {
    setSlotPick(doc, lunch, diner, true, DEMO_ORIGIN, tick);
  }

  // 아직 정하지 않은 곳
  addPin("용두산공원", "sight", 35.1006, 129.0324, MINJI, [MINJI, JUNHO]);
  addPin("다대포해수욕장", "sight", 35.0467, 128.966, SEOYEON, [SEOYEON]);

  // 지운 장소(결정 0078). 되살려 볼 수 있게 표와 댓글을 단 뒤 지운다.
  const igidae = addPin("이기대공원", "sight", 35.1239, 129.1205, SEOYEON, [
    SEOYEON,
  ]);
  comment(igidae, JUNHO, "둘째 날은 바다만 봐도 충분해요");
  deletePin(doc, igidae, by(JUNHO));

  const lodgings = LODGINGS.map((lodging) => {
    const { lat, lng } = lodging.position;
    const pinId = addPin(
      lodging.name,
      "lodging",
      lat,
      lng,
      lodging.by,
      lodging.votes,
    );
    setPinPrice(doc, pinId, lodging.price, DEMO_ORIGIN);
    setPinMemo(doc, pinId, lodging.memo, DEMO_ORIGIN);
    return { pinId, position: lodging.position };
  });

  const [waves, moonlight] = lodgings;
  if (moonlight && waves) {
    comment(moonlight.pinId, JUNHO, "밤에 바로 앞 해변을 걸을 수 있어요");
    comment(waves.pinId, SEOYEON, "조식을 빼면 2만 원 싸대요");
    comment(waves.pinId, MINJI, "그러면 여기도 괜찮겠다");
  }
  comment(gamcheon, MINJI, "오르막이 많으니 편한 신발을 신고 가요");

  const pack = (text: string, each: boolean, group: string | null) =>
    addPackingItem(doc, { text, each, group }, { origin: DEMO_ORIGIN });
  const battery = pack("보조 배터리", false, "전자기기");
  const mat = pack("돗자리", false, null);
  const idCard = pack("신분증", true, "서류");
  if (battery && mat && idCard) {
    setPackingAssignee(doc, battery, JUNHO, DEMO_ORIGIN);
    setPackingAssignee(doc, mat, ME, DEMO_ORIGIN);
    setPacked(doc, battery, true, by(JUNHO));
    setPacked(doc, idCard, true, by(MINJI));
  }

  // 나를 부른 댓글은 맨 마지막에 쓴다. 이 앞의 일은 본 것으로 치고 이것만 새 소식으로 보인다(결정 0075).
  const seenUntil = clock;
  comment(
    gamcheon,
    MINJI,
    `${mentionToken(ME)} 해 질 때 가면 골목 사진이 예뻐요. 같이 가요!`,
  );

  return { lodgings, seenUntil };
}
