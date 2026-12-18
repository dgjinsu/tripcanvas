// 댓글에서 참여자 부르기(결정 0075).
// 부른 사람은 댓글 글 안에 `<@참여자 id>`로 담는다. 이름은 바뀔 수 있어서 글에 굳혀 두지 않고 그릴 때 찾는다.
// 댓글은 고치지 않으므로(결정 0059) 누구를 불렀는지는 쓸 때 한 번 정해지고, 따로 키를 두지 않는다.

/** 부르는 표시. 참여자 id는 UUID지만 견본 여행의 id(`demo-minji`)도 받는다 */
const TOKEN = /<@([0-9A-Za-z_-]{1,64})>/g;

/** 한 댓글에서 부를 수 있는 횟수. 표시 하나가 40자쯤이라 문서가 커지지 않게 막는다 */
export const MENTIONS_MAX = 10;

/** `@` 뒤에 이만큼까지 친 글로 참여자를 찾는다 */
const QUERY_MAX = 20;

/** 이름을 찾지 못한 사람. 댓글과 새 소식의 "알 수 없는 사람"과 같다 */
const UNKNOWN_NAME = "알 수 없는 사람";

export type CommentPart =
  { kind: "text"; text: string } | { kind: "mention"; id: string };

/** 고른 사람. `name`은 입력칸에 `@name`으로 보이는 글이다 */
export interface MentionPick {
  id: string;
  name: string;
}

export function mentionToken(participantId: string): string {
  return `<@${participantId}>`;
}

/** 글과 부른 사람으로 나눈다. 빈 글 조각은 넣지 않는다 */
export function splitMentions(text: string): CommentPart[] {
  const parts: CommentPart[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index;
    if (start > last) {
      parts.push({ kind: "text", text: text.slice(last, start) });
    }
    parts.push({ kind: "mention", id: match[1] ?? "" });
    last = start + match[0].length;
  }
  if (last < text.length) {
    parts.push({ kind: "text", text: text.slice(last) });
  }
  return parts;
}

/** 부른 참여자 id. 처음 부른 순서이고 겹치지 않는다 */
export function mentionedIds(text: string): string[] {
  return [
    ...new Set(Array.from(text.matchAll(TOKEN), (match) => match[1] ?? "")),
  ];
}

/** 부른 횟수. 같은 사람을 두 번 불러도 두 번이다 */
export function mentionCount(text: string): number {
  return Array.from(text.matchAll(TOKEN)).length;
}

/** 댓글 길이. 부른 사람은 한 글자로 센다. 이름이 바뀌어도 길이가 그대로다 */
export function commentLength(text: string): number {
  return text.replace(TOKEN, "@").length;
}

/** 부른 사람을 `@이름`으로 바꾼 글. 낭독기와 새 소식에 쓴다 */
export function mentionText(
  text: string,
  nameOf: (participantId: string) => string | null,
): string {
  return splitMentions(text)
    .map((part) =>
      part.kind === "text" ? part.text : `@${nameOf(part.id) ?? UNKNOWN_NAME}`,
    )
    .join("");
}

/** 앞 글자가 글자나 숫자면 `@`는 부르는 표시가 아니다. `a@b.com` 같은 글이다 */
function startsMention(text: string, at: number): boolean {
  return (
    text[at] === "@" && (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1] ?? ""))
  );
}

/** 손으로 친 `<@…>`가 부르는 표시로 읽히지 않게 `@`를 전각으로 바꾼다 */
function escapePlain(text: string): string {
  return text.replace(TOKEN, (match) => `<＠${match.slice(2)}`);
}

/**
 * 입력칸 글을 문서에 쓸 글로 바꾼다. 고른 사람의 `@이름`만 부르는 표시가 된다.
 * 이름이 겹치면 긴 이름부터 맞춘다. 같은 이름을 고른 사람이 둘이면 나온 순서대로 고른 순서를 따른다.
 * 이름을 지우거나 고쳐서 `@이름`이 남지 않으면 그 사람은 부르지 않는다.
 */
export function encodeMentions(
  text: string,
  picks: readonly MentionPick[],
): string {
  const longest = picks
    .filter((pick) => pick.name !== "")
    .sort((a, b) => b.name.length - a.name.length);
  const seen = new Map<string, number>();
  let out = "";
  let plain = "";
  let i = 0;
  while (i < text.length) {
    const pick = startsMention(text, i)
      ? longest.find((p) => text.startsWith(p.name, i + 1))
      : undefined;
    if (pick) {
      const same = picks.filter((p) => p.name === pick.name);
      const n = seen.get(pick.name) ?? 0;
      seen.set(pick.name, n + 1);
      const chosen = same[Math.min(n, same.length - 1)] ?? pick;
      out += escapePlain(plain) + mentionToken(chosen.id);
      plain = "";
      i += 1 + pick.name.length;
      continue;
    }
    plain += text[i];
    i += 1;
  }
  return out + escapePlain(plain);
}

/** 문서에 쓴 글(또는 쓰다 만 글)을 입력칸 글과 고른 사람으로 되돌린다 */
export function decodeMentions(
  stored: string,
  nameOf: (participantId: string) => string | null,
): { text: string; picks: MentionPick[] } {
  const picks: MentionPick[] = [];
  let text = "";
  for (const part of splitMentions(stored)) {
    if (part.kind === "text") {
      text += part.text;
      continue;
    }
    const name = nameOf(part.id) ?? UNKNOWN_NAME;
    picks.push({ id: part.id, name });
    text += `@${name}`;
  }
  return { text, picks };
}

/**
 * 커서 바로 앞에서 치고 있는 `@…`. 없으면 null이다.
 * `@`부터 커서까지 빈칸이 없고 20자를 넘지 않아야 한다.
 */
export function activeMention(
  text: string,
  caret: number,
): { start: number; query: string } | null {
  for (let i = caret - 1; i >= 0 && caret - i <= QUERY_MAX + 1; i -= 1) {
    const char = text[i] ?? "";
    if (/\s/.test(char)) {
      return null;
    }
    if (char === "@") {
      return startsMention(text, i)
        ? { start: i, query: text.slice(i + 1, caret) }
        : null;
    }
  }
  return null;
}

/** 치고 있던 `@…`를 고른 사람의 `@이름 `으로 바꾼다. 바꾼 글과 커서 자리를 돌려준다 */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const rest = text.slice(caret);
  const space = rest.startsWith(" ") ? "" : " ";
  const head = `${text.slice(0, start)}@${name}${space}`;
  return { text: head + rest, caret: head.length + (space ? 0 : 1) };
}

interface PersonLike {
  id: string;
  nickname: string;
  removed?: boolean;
}

/** 부를 수 있는 사람. 나와 내보낸 사람은 뺀다. 이름이 친 글로 시작하는 사람이 먼저다 */
export function mentionCandidates<T extends PersonLike>(
  participants: readonly T[],
  query: string,
  meId: string,
): T[] {
  const q = query.toLocaleLowerCase("ko-KR");
  const scored = participants.flatMap((person) => {
    if (person.removed === true || person.id === meId) {
      return [];
    }
    const at = person.nickname.toLocaleLowerCase("ko-KR").indexOf(q);
    return at === -1 ? [] : [{ person, first: at === 0 }];
  });
  return scored
    .sort((a, b) => Number(b.first) - Number(a.first))
    .map(({ person }) => person);
}
