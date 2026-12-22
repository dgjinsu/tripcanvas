// 새 소식 패널에 적을 글과 날짜 묶음(결정 0067). React를 가져오지 않는다.
import { mentionText } from "../collab/mentions";
import { withObject, withSubject } from "../text/korean";
import { addDays, formatDate } from "../trip/days";
import { UNKNOWN_PERSON } from "../trip/participants";
import { wonText } from "../trip/moneyText";
import { shownTime, type NewsEvent, type NewsGroup } from "./newsEvents";

interface PersonLike {
  id: string;
  nickname: string;
  color: string;
}

/** 줄을 펼치면 나오는 장소 */
export interface NewsTarget {
  key: string;
  pinId: string;
  label: string;
}

export interface NewsRow {
  id: string;
  kind: NewsEvent["kind"];
  avatar: { nickname: string; color: string };
  /** 한 사람의 이름 */
  name: string;
  /** 이름 바로 뒤에 붙는 글. 조사부터 시작한다 */
  rest: string;
  /** 댓글 글이나 묶은 장소 이름. 없으면 null이다 */
  detail: string | null;
  /** "2시간 전"이나 "오후 2:05". 언제인지 모르면 null이다 */
  time: string | null;
  /** 누르면 열 카드. 준비물, 지운 장소, 여러 장소를 묶은 줄이면 null이다 */
  pinId: string | null;
  /** 묶은 장소. 둘 이상일 때만 있다 */
  targets: NewsTarget[];
}

export interface NewsDay {
  /** "오늘", "어제", "12월 15일(화)" */
  label: string;
  rows: NewsRow[];
}

export interface NewsNames {
  /** 핀 이름. 화면의 다른 곳과 같은 계산을 쓴다 */
  pinName: (pinId: string) => string;
  /** 자리의 제목. 정한 뒤에는 핀 이름이 장소 이름이라 따로 받는다 */
  slotTitle: (pinId: string) => string;
  participants: readonly PersonLike[];
  /** 보낸 돈의 보낸 사람과 받은 사람이 나면 "나"로 적는다 */
  meId?: string;
}

/** 이름을 두 개까지 적고 나머지는 센다 */
function listNames(names: readonly string[], unit: "곳" | "개"): string {
  const more = names.length - 2;
  return names.slice(0, 2).join(", ") + (more > 0 ? ` 외 ${more}${unit}` : "");
}

function describe(
  events: NewsGroup["events"],
  { pinName, slotTitle, participants, meId }: NewsNames,
): { text: string; detail: string | null } {
  const [first] = events;
  const said =
    first.text === undefined
      ? null
      : mentionText(
          first.text,
          (id) => participants.find((p) => p.id === id)?.nickname ?? null,
        );
  const count = events.length;
  const pin = first.pinId === null ? "" : pinName(first.pinId);
  const many = count > 1;
  const pins = many ? listNames(pinLabels(events, pinName), "곳") : null;
  switch (first.kind) {
    case "pin":
      return {
        text: `${many ? `장소 ${count}곳을` : withObject(pin)} 후보로 넣었어요`,
        detail: pins,
      };
    case "route":
      return {
        text: `${many ? `장소 ${count}곳을` : withObject(pin)} 동선에 넣었어요`,
        detail: pins,
      };
    case "vote":
      return {
        text: `${many ? `장소 ${count}곳` : pin}에 투표했어요`,
        detail: pins,
      };
    case "slot":
      return {
        text: `‘${slotTitle(first.pinId ?? "")}’ 자리를 넣었어요`,
        detail: null,
      };
    case "confirm":
      return { text: `${withObject(pin)} 확정했어요`, detail: null };
    case "lodging":
      return {
        text: `${withObject(pin)} ${(first.nights ?? []).join("·")}박째 숙소로 정했어요`,
        detail: null,
      };
    case "choice":
      return {
        text: `‘${slotTitle(first.pinId ?? "")}’ 자리에 갈 곳을 정했어요`,
        detail: pin,
      };
    case "comment":
      return {
        text: `${pin}에 ${many ? `댓글 ${count}개를` : "댓글을"} 남겼어요`,
        detail: said,
      };
    case "mention":
      return {
        text: `${pin} 댓글에서 나를 ${many ? `${count}번 ` : ""}불렀어요`,
        detail: said,
      };
    case "delete": {
      // 지운 핀은 pinName으로 찾을 수 없다. 기록의 이름을 쓴다.
      const label = first.text ?? "";
      return many
        ? {
            text: `장소 ${count}곳을 지웠어요`,
            detail: listNames(
              events.map((e) => e.text ?? ""),
              "곳",
            ),
          }
        : { text: `${withObject(label)} 지웠어요`, detail: null };
    }
    case "payment":
    case "received": {
      const { from, to, won } = first.payment ?? { from: "", to: "", won: 0 };
      const person = (id: string) =>
        id === meId
          ? "나"
          : (participants.find((p) => p.id === id)?.nickname ??
            "알 수 없는 사람");
      const amount = wonText(won);
      if (first.kind === "received") {
        const sender = from === meId ? "내가" : withSubject(person(from));
        return {
          text: `${sender} 보낸 ${withObject(amount)} 받았어요`,
          detail: null,
        };
      }
      return {
        text:
          first.by === from
            ? `${person(to)}에게 ${amount} 보냈어요`
            : first.by === to
              ? `${person(from)}에게서 ${amount} 받았어요`
              : `${person(from)} → ${person(to)} ${withObject(amount)} 보낸 돈으로 적었어요`,
        detail: null,
      };
    }
    case "packing": {
      const item = first.text ?? "";
      return many
        ? {
            text: `준비물 ${count}개를 챙겼어요`,
            detail: listNames(
              events.map((e) => e.text ?? ""),
              "개",
            ),
          }
        : {
            text: `준비물 ‘${item}’${withObject(item).slice(item.length)} 챙겼어요`,
            detail: null,
          };
    }
  }
}

function pinLabels(
  events: readonly NewsEvent[],
  pinName: (pinId: string) => string,
): string[] {
  return events.flatMap((e) => (e.pinId === null ? [] : [pinName(e.pinId)]));
}

/** 이 기기의 시간대로 본 날짜. `2027-01-10` 꼴 */
function localDate(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function dayLabel(date: string, today: string): string {
  if (date === today) {
    return "오늘";
  }
  if (date === addDays(today, -1)) {
    return "어제";
  }
  const year = date.slice(0, 4);
  return year === today.slice(0, 4)
    ? formatDate(date)
    : `${year}년 ${formatDate(date)}`;
}

/** 오늘이면 "방금", "5분 전", "2시간 전". 다른 날은 날짜가 제목에 있어 시각만 적는다 */
function timeText(at: number, now: number, today: boolean): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) {
    return "방금";
  }
  if (today) {
    return minutes < 60
      ? `${minutes}분 전`
      : `${Math.floor(minutes / 60)}시간 전`;
  }
  const d = new Date(at);
  const hour = d.getHours();
  const minute = String(d.getMinutes()).padStart(2, "0");
  return `${hour < 12 ? "오전" : "오후"} ${hour % 12 === 0 ? 12 : hour % 12}:${minute}`;
}

/** 날짜별로 나눈 줄. 최근 날짜부터이고, 언제인지 모르는 것은 맨 뒤다 */
export function buildNewsDays(
  groups: readonly NewsGroup[],
  names: NewsNames,
  now: number,
): NewsDay[] {
  const today = localDate(now);
  const days = new Map<string, NewsDay>();
  const unknown: NewsRow[] = [];
  for (const { id, events } of groups) {
    const [first] = events;
    const person = names.participants.find((p) => p.id === first.by);
    const name = person?.nickname ?? "알 수 없는 사람";
    const at = shownTime(first.at, now);
    const date = at === null ? null : localDate(at);
    const { text, detail } = describe(events, names);
    // 지운 장소는 카드가 없다. 묶은 줄도 펼치지 않고 지운 장소를 연다.
    const deleted = first.kind === "delete";
    const samePin = deleted || events.every((e) => e.pinId === first.pinId);
    const row: NewsRow = {
      id,
      kind: first.kind,
      avatar: person ?? UNKNOWN_PERSON,
      name,
      rest: `${withSubject(name).slice(name.length)} ${text}`,
      detail,
      time: at === null ? null : timeText(at, now, date === today),
      pinId: samePin && !deleted ? first.pinId : null,
      targets: samePin
        ? []
        : events.flatMap(({ key, pinId }) =>
            pinId === null ? [] : [{ key, pinId, label: names.pinName(pinId) }],
          ),
    };
    if (date === null) {
      unknown.push(row);
      continue;
    }
    const day = days.get(date);
    if (day) {
      day.rows.push(row);
    } else {
      days.set(date, { label: dayLabel(date, today), rows: [row] });
    }
  }
  return [
    ...days.values(),
    ...(unknown.length > 0
      ? [{ label: "언제인지 알 수 없어요", rows: unknown }]
      : []),
  ];
}
