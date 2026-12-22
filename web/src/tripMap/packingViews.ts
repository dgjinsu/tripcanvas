// 준비물 목록을 그릴 모양으로 바꾸는 계산(결정 0060). React를 가져오지 않는다.

import type { Role } from "../auth/participantToken";
import { EACH, type PackingItem } from "../collab/packing";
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
    if (item.assignee === EACH) {
      groups.mine.push({
        id: item.id,
        text: item.text,
        assignee: EACH,
        assigneeLabel: "각자 챙기기",
        checked: item.packedBy.includes(meId),
        note: eachNote(item.packedBy, participants, meId),
      });
      continue;
    }
    const person = item.assignee === null ? undefined : byId.get(item.assignee);
    const assignee =
      item.assignee === null || person?.removed === true ? null : item.assignee;
    const row: PackingRow = {
      id: item.id,
      text: item.text,
      assignee: assignee ?? "",
      assigneeLabel:
        assignee === null ? "정하지 않음" : (person?.nickname ?? UNKNOWN),
      checked: item.packed !== null,
      note:
        item.packed === null
          ? null
          : packedNote(item.packed.by, assignee, byId, meId),
    };
    if (assignee === null) {
      groups.unassigned.push(row);
    } else if (assignee === meId) {
      groups.mine.push(row);
    } else {
      groups.others.push(row);
    }
  }
  return groups;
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
