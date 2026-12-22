// 준비물 목록을 그릴 모양으로 바꾸는 계산(결정 0060, 0098). React를 가져오지 않는다.

import type { Role } from "../auth/participantToken";
import {
  EACH,
  PACKING_COUNT_MAX,
  PACKING_TEXT_MAX,
  type PackingChanges,
  type PackingItem,
} from "../collab/packing";
import { withSubject } from "../text/korean";
import { isTraveler } from "../trip/participants";

interface PersonLike {
  id: string;
  nickname: string;
  removed?: boolean;
  role?: Role;
}

export interface PackingRow {
  id: string;
  text: string;
  /** 맡은 사람 고르기의 값. `EACH`, 참여자 id, 맡은 사람이 없으면 빈 글 */
  assignee: string;
  /** 맡은 사람 자리에 쓸 글 */
  assigneeLabel: string;
  /** 묶음 이름. 없으면 null이다 */
  group: string | null;
  /** 개수. 1이면 적지 않는다 */
  count: number;
  /** 체크 칸. 각자 챙길 것이면 내 체크다 */
  checked: boolean;
  /** 글 아래의 작은 안내. 없으면 null이다 */
  note: string | null;
}

export interface PackingGroups {
  /** 각자 챙길 것과 내가 맡은 것 */
  mine: PackingRow[];
  unassigned: PackingRow[];
  others: PackingRow[];
}

/** 묶음별로 볼 때의 한 묶음 */
export interface PackingSection {
  /** 묶음 이름. 묶음 없음이면 null이다 */
  group: string | null;
  rows: PackingRow[];
  /** 체크한 줄 수. 각자 챙길 것은 내 체크를 센다 */
  done: number;
}

export interface AssigneeOption {
  value: string;
  label: string;
}

const UNKNOWN = "알 수 없는 사람";

/** 빈 목록에서 누르면 바로 들어가는 것. 여행마다 거의 늘 챙기는 것만 둔다 */
const IDEAS = {
  shared: ["구급약", "우산", "멀티탭", "물티슈", "비닐봉지"],
  each: ["신분증", "충전기", "세면도구", "잠옷", "갈아입을 옷", "먹는 약"],
};

/** 보여 줄 것. 이미 목록에 있는 글은 함께와 각자를 가리지 않고 뺀다 */
export function packingIdeas(
  items: readonly Pick<PackingItem, "text">[],
  each: boolean,
): string[] {
  const listed = new Set(items.map((item) => item.text.trim()));
  return IDEAS[each ? "each" : "shared"].filter((text) => !listed.has(text));
}

/**
 * 맡은 사람 고르기. 나를 앞에 두고, 내보낸 사람과 보기 권한인 사람은 뺀다(결정 0103).
 * 이미 보기 권한인 사람에게 맡긴 것은 화면이 지금 값으로 따로 보여 준다.
 */
export function assigneeOptions(
  participants: readonly PersonLike[],
  meId: string,
): AssigneeOption[] {
  const people = participants.filter(isTraveler);
  const me = people.filter((p) => p.id === meId);
  const rest = people.filter((p) => p.id !== meId);
  return [
    { value: "", label: "정하지 않음" },
    { value: EACH, label: "각자 챙기기" },
    ...me.map((p) => ({ value: p.id, label: `${p.nickname} (나)` })),
    ...rest.map((p) => ({ value: p.id, label: p.nickname })),
  ];
}

/**
 * 준비물을 세 묶음으로 나눈다. 묶음 안의 순서는 목록의 순서다. 체크해도 줄을 옮기지 않는다.
 * 내보낸 사람이 맡은 것은 맡은 사람이 없는 것으로 본다. 문서는 고치지 않는다.
 * 참여자 목록에 없는 사람이 맡은 것은 남이 맡은 것으로 둔다. 목록이 아직 낡았을 수 있다.
 */
export function buildPackingGroups(
  items: readonly PackingItem[],
  participants: readonly PersonLike[],
  meId: string,
): PackingGroups {
  const byId = new Map(participants.map((p) => [p.id, p]));
  const groups: PackingGroups = { mine: [], unassigned: [], others: [] };
  for (const item of items) {
    const { row, bucket } = toRow(item, byId, participants, meId);
    groups[bucket].push(row);
  }
  return groups;
}

/**
 * 묶음별로 나눈다(결정 0098). 묶음의 순서와 묶음 안의 순서는 목록의 순서다(`readPacking`).
 * 줄의 모양과 안내 글은 사람별로 볼 때와 같다.
 */
export function buildPackingSections(
  items: readonly PackingItem[],
  participants: readonly PersonLike[],
  meId: string,
): PackingSection[] {
  const byId = new Map(participants.map((p) => [p.id, p]));
  const sections: PackingSection[] = [];
  for (const item of items) {
    const { row } = toRow(item, byId, participants, meId);
    let section = sections.at(-1);
    if (section?.group !== item.group) {
      section = { group: item.group, rows: [], done: 0 };
      sections.push(section);
    }
    section.rows.push(row);
    section.done += row.checked ? 1 : 0;
  }
  return sections;
}

/** 준비물 하나를 줄로 바꾸고 사람별로 볼 때의 묶음을 정한다 */
function toRow(
  item: PackingItem,
  byId: ReadonlyMap<string, PersonLike>,
  participants: readonly PersonLike[],
  meId: string,
): { row: PackingRow; bucket: keyof PackingGroups } {
  const base = {
    id: item.id,
    text: item.text,
    group: item.group,
    count: item.count,
  };
  if (item.assignee === EACH) {
    return {
      bucket: "mine",
      row: {
        ...base,
        assignee: EACH,
        assigneeLabel: "각자 챙기기",
        checked: item.packedBy.includes(meId),
        note: eachNote(item.packedBy, participants, meId),
      },
    };
  }
  const person = item.assignee === null ? undefined : byId.get(item.assignee);
  const assignee =
    item.assignee === null || person?.removed === true ? null : item.assignee;
  return {
    bucket:
      assignee === null ? "unassigned" : assignee === meId ? "mine" : "others",
    row: {
      ...base,
      assignee: assignee ?? "",
      assigneeLabel:
        assignee === null ? "정하지 않음" : (person?.nickname ?? UNKNOWN),
      checked: item.packed !== null,
      note:
        item.packed === null
          ? null
          : packedNote(item.packed.by, assignee, byId, meId),
    },
  };
}

/**
 * 지금 여행에 있고 같이 가는 사람만 센다. 나중에 들어온 사람도 저절로 들어간다.
 * 보기 권한인 사람은 체크하지 못하므로 세지 않는다(결정 0103).
 */
function eachNote(
  packedBy: readonly string[],
  participants: readonly PersonLike[],
  meId: string,
): string | null {
  const people = participants.filter(isTraveler);
  if (people.length === 0) {
    return null;
  }
  const waiting = people.filter((p) => !packedBy.includes(p.id));
  if (waiting.length === 0) {
    return `${people.length}명 모두 챙겼어요`;
  }
  const names = [
    ...waiting.filter((p) => p.id === meId).map(() => "나"),
    ...waiting.filter((p) => p.id !== meId).map((p) => p.nickname),
  ];
  return `${people.length}명 중 ${people.length - waiting.length}명 · 아직: ${names.join(", ")}`;
}

/** 맡은 사람이 스스로 체크했으면 적지 않는다. 내보낸 사람의 체크는 남기고 알린다 */
function packedNote(
  by: string | null,
  assignee: string | null,
  byId: ReadonlyMap<string, PersonLike>,
  meId: string,
): string | null {
  if (by === null || by === assignee) {
    return null;
  }
  if (by === meId) {
    return "내가 챙겼어요";
  }
  const person = byId.get(by);
  const name = person?.nickname ?? UNKNOWN;
  return person?.removed === true
    ? `나간 ${withSubject(name)} 챙겼다고 표시했어요`
    : `${withSubject(name)} 챙겼어요`;
}

/** 머리의 한 줄. 내가 챙길 것이 없으면 null이다 */
export function packingSummary(groups: PackingGroups): string | null {
  if (groups.mine.length === 0) {
    return null;
  }
  const left = groups.mine.filter((row) => !row.checked).length;
  return left === 0
    ? "내가 챙길 것을 다 챙겼어요"
    : `내가 챙길 것이 ${left}개 남았어요`;
}

/** 준비물에 나오는 참여자 id. 목록에 없는 사람이 있으면 참여자를 다시 받는다(결정 0008) */
export function packingPeople(items: readonly PackingItem[]): string[] {
  return items.flatMap((item) => [
    ...(item.assignee !== null && item.assignee !== EACH
      ? [item.assignee]
      : []),
    ...(item.packed?.by ? [item.packed.by] : []),
    ...item.packedBy,
  ]);
}

/** 묶음 이름으로 권하는 것. 이미 쓰는 묶음 뒤에 아직 안 쓴 것을 둔다 */
const GROUP_IDEAS = ["옷", "세면도구", "서류", "전자기기", "약", "먹을 것"];

/** 묶음 칸에서 고를 이름. 이미 쓰는 묶음을 목록 순서로 먼저 두고, 아직 안 쓴 권하는 이름을 뒤에 둔다 */
export function groupOptions(
  items: readonly Pick<PackingItem, "group">[],
): string[] {
  const used = [
    ...new Set(
      items.flatMap((item) => (item.group === null ? [] : [item.group])),
    ),
  ];
  return [...used, ...GROUP_IDEAS.filter((name) => !used.includes(name))];
}

/** 줄 앞의 글머리표. "- ", "• ", "[ ] ", "☐", "1. " 같은 것이다. 숫자는 뒤에 빈칸이 있어야 한다("1.5L 물") */
const BULLET =
  /^(?:[-*+•·∙▪◦‣○●□■☐☑✅✔✓]\uFE0F?\s*|\[[ xX✓]?\]\s*|\d{1,3}[.)]\s+)/u;

/** 글 끝의 개수. "양말 x3", "양말 ×3", "건전지 4개"다. "아이폰 15"처럼 단위가 없는 숫자는 글로 둔다 */
const COUNT_TAILS = [
  /^(.*\S)\s*[x×X]\s*(\d{1,2})$/u,
  /^(.*\S)\s*(\d{1,2})\s*개$/u,
];

/** 넣을 한 줄. 글머리표를 떼고 글 끝의 개수를 읽는다. 빈 줄이면 null이다 */
export function parsePackingLine(
  line: string,
): { text: string; count: number } | null {
  const text = line.trim().replace(BULLET, "").trim();
  if (text === "") {
    return null;
  }
  for (const tail of COUNT_TAILS) {
    const match = tail.exec(text);
    const count = Number(match?.[2]);
    if (match && count >= 1 && count <= PACKING_COUNT_MAX) {
      return { text: match[1]!.trim(), count };
    }
  }
  return { text, count: 1 };
}

/** 여러 줄 넣기를 읽은 결과 */
export interface PackingPaste {
  /** 넣을 것. 줄 순서다 */
  lines: { text: string; count: number }[];
  /** 이미 목록에 있거나 앞 줄과 같은 글이라 뺀 줄 수 */
  duplicates: number;
  /** 글이 길어서 뺀 줄 수 */
  tooLong: number;
}

/**
 * 붙여 넣은 글을 한 줄에 하나씩 읽는다. 빈 줄은 건너뛴다.
 * 목록에 이미 있는 글과 앞 줄과 같은 글은 뺀다. 다시 붙여 넣어도 두 벌이 되지 않게 한다.
 */
export function parsePackingLines(
  text: string,
  existing: readonly Pick<PackingItem, "text">[],
): PackingPaste {
  const seen = new Set(existing.map((item) => item.text.trim()));
  const paste: PackingPaste = { lines: [], duplicates: 0, tooLong: 0 };
  for (const raw of text.split(/\r\n|\r|\n/)) {
    const line = parsePackingLine(raw);
    if (line === null) {
      continue;
    }
    if (line.text.length > PACKING_TEXT_MAX) {
      paste.tooLong += 1;
    } else if (seen.has(line.text)) {
      paste.duplicates += 1;
    } else {
      seen.add(line.text);
      paste.lines.push(line);
    }
  }
  return paste;
}

/** 글이 든 줄이 둘 이상이면 여러 줄 넣기로 받는다 */
export function isMultiLine(text: string): boolean {
  return (
    text.split(/\r\n|\r|\n/).filter((line) => parsePackingLine(line) !== null)
      .length >= 2
  );
}

/** 여러 줄 넣기 칸 아래의 안내. 넣을 것이 없으면 그것만 적는다 */
export function pasteNote(paste: PackingPaste, room: number): string {
  const parts: string[] = [];
  if (paste.lines.length === 0) {
    parts.push("넣을 줄이 없어요.");
  } else if (paste.lines.length > room) {
    parts.push(
      room === 0
        ? "준비물이 가득 차서 넣을 수 없어요."
        : `${paste.lines.length}개 가운데 앞의 ${room}개만 넣을 수 있어요.`,
    );
  } else {
    parts.push(`${paste.lines.length}개를 넣어요.`);
  }
  if (paste.duplicates > 0) {
    parts.push(`이미 있는 ${paste.duplicates}개는 빼요.`);
  }
  if (paste.tooLong > 0) {
    parts.push(`${PACKING_TEXT_MAX}자가 넘는 ${paste.tooLong}줄은 빼요.`);
  }
  return parts.join(" ");
}

/** 고치기 칸의 값. 묶음이 없으면 빈 글이다 */
export interface PackingDraftFields {
  text: string;
  group: string;
  count: number;
}

/** 줄의 지금 값으로 고치기 칸을 채운다 */
export function draftFields(row: PackingRow): PackingDraftFields {
  return { text: row.text, group: row.group ?? "", count: row.count };
}

/**
 * 저장할 칸. 고치기를 열 때(`from`)와 달라진 칸만 넣는다.
 * 손대지 않은 칸을 쓰지 않아 그사이 남이 고친 값을 지킨다.
 */
export function draftChanges(
  draft: PackingDraftFields,
  from: PackingDraftFields,
): PackingChanges {
  const changes: PackingChanges = {};
  if (draft.text.trim() !== from.text) {
    changes.text = draft.text;
  }
  if (draft.group.trim() !== from.group) {
    changes.group = draft.group.trim() === "" ? null : draft.group.trim();
  }
  if (draft.count !== from.count) {
    changes.count = draft.count;
  }
  return changes;
}
