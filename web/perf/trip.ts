import { createHmac, randomUUID } from "node:crypto";
import type * as Y from "yjs";
import type { FakePlace } from "../e2e/fakes/places";
import { psql } from "../e2e/seed";
import { JWT_SECRET } from "../e2e/settings";
import { addComment, TRIP_COMMENTS_MAX } from "../src/collab/comments";
import { confirmLodging } from "../src/collab/lodging";
import {
  createPins,
  setPinMemo,
  setPinPrice,
  type Category,
  type NewPin,
} from "../src/collab/pins";
import { confirmPin } from "../src/collab/route";
import { vote } from "../src/collab/votes";
import { PARTICIPANT_COLORS } from "../src/trip/colors";
import { PIN_COUNT, POSTGRES } from "./settings";

// 재는 여행. 부를 때마다 여행 id와 핀 id만 다르고 모양은 같다.

export interface Member {
  id: string;
  nickname: string;
  color: string;
  token: string;
}

export interface PerfTrip {
  id: string;
  title: string;
  members: Member[];
}

export const DAY_COUNT = 5;

/** 댓글 수. 여행 하나의 상한이다. 댓글 없이 재려면 PERF_COMMENTS=0을 준다 */
const COMMENT_COUNT = Number(process.env.PERF_COMMENTS ?? TRIP_COMMENTS_MAX);

/** 정해진 씨앗의 난수. 돌릴 때마다 같은 자리와 같은 표가 나온다 */
export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

const AREA = { south: 35.05, north: 35.24, west: 128.95, east: 129.23 };

function spot(random: () => number) {
  return {
    lat: AREA.south + random() * (AREA.north - AREA.south),
    lng: AREA.west + random() * (AREA.east - AREA.west),
  };
}

const KAKAO_PINS = PIN_COUNT / 2;

/** 카카오 핀이 가리키는 장소. 가짜 로컬 서버가 이것으로 답한다. 맨 앞은 여행 지역의 가운데를 찾는 데 쓴다 */
export const PERF_PLACES: readonly FakePlace[] = (() => {
  const random = seededRandom(7);
  return [
    {
      id: "800000",
      name: "부산 가운데",
      address: "부산",
      lat: 35.145,
      lng: 129.09,
    },
    ...Array.from({ length: KAKAO_PINS }, (_, i) => ({
      id: String(800_001 + i),
      name: `카카오 장소 ${pad(i)}`,
      address: `부산 가짜로 ${i + 1}`,
      ...spot(random),
    })),
  ];
})();

function pad(i: number): string {
  return String(i + 1).padStart(3, "0");
}

/**
 * 여행과 참여자 6명을 넣는다. 한 여행의 참여자는 색 수(6)를 넘지 못한다.
 * 접속 10대는 한 사람이 기기 둘을 쓰는 것으로 채운다(결정 0009).
 */
export function seedPerfTrip(): PerfTrip {
  const id = randomUUID();
  const members = PARTICIPANT_COLORS.map(({ value }, i) => {
    const memberId = randomUUID();
    return {
      id: memberId,
      nickname: `참여자${i + 1}`,
      color: value,
      token: signToken(id, memberId),
    };
  });
  const title = `부산 핀 ${PIN_COUNT}개 여행`;
  psql(
    POSTGRES,
    `
    insert into trip (id, title, start_date, end_date, region)
      values (:'trip', :'title', '2030-05-03', '2030-05-07', '부산');
    insert into participant (id, trip_id, nickname, color)
      select (m->>'id')::uuid, :'trip', m->>'nickname', m->>'color'
      from jsonb_array_elements((:'members')::jsonb) m;
    `,
    {
      trip: id,
      title,
      members: JSON.stringify(
        members.map(({ id, nickname, color }) => ({ id, nickname, color })),
      ),
    },
  );
  return { id, title, members };
}

/** API 서버가 주는 것과 같은 모양의 참여자 토큰(결정 0014) */
function signToken(tripId: string, participantId: string): string {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    iss: "tripcanvas",
    sub: participantId,
    trip: tripId,
    role: "EDIT",
    iat: now,
    exp: now + 24 * 60 * 60,
  })}`;
  const signature = createHmac("sha256", JWT_SECRET)
    .update(body)
    .digest("base64url");
  return `${body}.${signature}`;
}

const PLACE_CATEGORIES: readonly Category[] = [
  "food",
  "cafe",
  "sight",
  "transport",
  "other",
];

export interface FilledPins {
  /** Day에 든 확정 핀 */
  stops: string[];
  /** 숙소가 아닌 후보 */
  candidates: string[];
  /** 직접 핀. 끌 수 있다 */
  dropped: string[];
}

/**
 * 빈 여행 문서에 핀 300개를 넣는다.
 * 직접 핀과 카카오 핀이 반반이다. 숙소 30곳, 확정 120곳(110곳은 Day 5개에, 10곳은 Day 없음), 나머지는 후보다.
 * 후보와 숙소마다 6명 가운데 절반쯤이 투표했다. 네 밤 가운데 세 밤의 숙소를 정했다.
 * 댓글은 COMMENT_COUNT개를 핀에 고루 단다(결정 0059).
 */
export function fillTrip(
  doc: Y.Doc,
  members: readonly Member[],
  origin: object,
): FilledPins {
  const random = seededRandom(42);
  const by = (i: number) => members[i % members.length]!.id;
  let clock = Date.UTC(2030, 0, 1);
  const now = () => (clock += 1000);

  const result: FilledPins = { stops: [], candidates: [], dropped: [] };
  const lodgings: string[] = [];
  const pinIds: string[] = [];
  let confirmed = 0;
  for (let i = 0; i < PIN_COUNT; i += 1) {
    const lodging = i % 10 === 0;
    const category = lodging
      ? "lodging"
      : PLACE_CATEGORIES[i % PLACE_CATEGORIES.length]!;
    const kakao = i % 2 === 0 ? null : PERF_PLACES[(i + 1) / 2]!;
    const place = lodging && i % 20 === 0 ? PERF_PLACES[0] : null;
    const input: NewPin =
      kakao === null
        ? {
            category,
            name: `${lodging ? "직접 찍은 숙소" : "직접 찍은 곳"} ${pad(i)}`,
            position: spot(random),
            ...(place ? { sourceUrl: "https://stay.invalid/rooms/1" } : {}),
          }
        : {
            category,
            kakao: {
              placeId: kakao.id,
              // 다섯에 하나는 체인점처럼 지역을 붙인 검색어다. 한 번에 안 나오고 지역을 나눠 다시 찾는다(결정 0040).
              query: i % 10 === 1 ? `부산 ${kakao.name}` : kakao.name,
            },
          };
    const [pinId] = createPins(doc, [input], {
      participantId: by(i),
      origin,
      now,
    });
    const id = pinId!;
    pinIds.push(id);
    if (kakao === null) {
      result.dropped.push(id);
    }
    if (i % 3 === 0) {
      setPinMemo(doc, id, `메모 ${i}: 저녁에 가면 줄이 길어요`, origin);
    }
    if (lodging) {
      lodgings.push(id);
      setPinPrice(doc, id, 50_000 + Math.floor(random() * 20) * 10_000, origin);
    } else if (i % 9 < 4 && confirmed < 120) {
      const day = confirmed < 110 ? (confirmed % DAY_COUNT) + 1 : null;
      confirmed += 1;
      confirmPin(doc, id, day, { participantId: by(i + 1), origin, now });
      if (day !== null) {
        result.stops.push(id);
      }
      continue;
    } else {
      result.candidates.push(id);
    }
    for (const member of members) {
      if (random() < 0.5) {
        vote(doc, id, member.id, origin, now);
      }
    }
  }
  confirmLodging(doc, lodgings[0]!, [1, 2], {
    participantId: by(0),
    origin,
    now,
  });
  confirmLodging(doc, lodgings[1]!, [3], { participantId: by(1), origin, now });
  for (let i = 0; i < COMMENT_COUNT; i += 1) {
    addComment(
      doc,
      pinIds[i % pinIds.length]!,
      `댓글 ${i}: 여기는 주차가 안 돼서 버스로 가야 해요`,
      { participantId: by(i), now },
    );
  }
  return result;
}
