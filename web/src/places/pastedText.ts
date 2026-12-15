// 붙여 넣은 글을 서버에 보내기 전에 화면이 먼저 재는 규칙(F-11, docs/architecture.md 'API > M4').
// 서버의 PastedText와 같은 방법으로 센다. 서버가 400을 돌려주기 전에 화면이 막는다.

/** 한 번에 보낼 수 있는 글자 수. JS 문자열 길이(UTF-16)로 센다. 서버(Java String.length)와 같다 */
export const PASTE_TEXT_MAX = 10_000;

/** 한 번에 보낼 수 있는 링크와 장소 이름의 수 */
export const PASTE_CANDIDATE_MAX = 20;

const URL_PATTERN = /\bhttps?:\/\/\S+/gi;
// 서버의 `\R`과 같은 줄바꿈이다. 세로 탭(\u000B)도 줄바꿈으로 센다.
// eslint-disable-next-line no-control-regex
const LINE_BREAK = new RegExp("\\r\\n|[\\n\\r\\u000B\\f\\u0085\\u2028\\u2029]");
const BULLET = /^(?:[-*•·▪◦‣]+\s*|\d{1,3}[.)]\s+)/;
const TRAILING_PUNCTUATION = ".,;:!?'\"";

function count(value: string, char: string): number {
  return value.split(char).length - 1;
}

/** 문장 끝의 마침표·쉼표와 짝이 없는 닫는 괄호를 뗀다. 서버의 trimTrailing과 같다. */
function trimTrailing(url: string): string {
  let result = url;
  while (result.length > 0) {
    const last = result.charAt(result.length - 1);
    const strip =
      TRAILING_PUNCTUATION.includes(last) ||
      (last === ")" && count(result, "(") < count(result, ")")) ||
      (last === "]" && count(result, "[") < count(result, "]")) ||
      last === ">";
    if (!strip) {
      break;
    }
    result = result.slice(0, -1);
  }
  return result;
}

/**
 * 서버가 후보로 나눌 링크와 장소 이름의 수. 빈 줄은 건너뛰고 겹치는 것은 한 번만 센다.
 * 링크가 있는 줄은 링크마다 하나, 없는 줄은 목록 표시를 뗀 이름 하나다.
 */
export function countPastedCandidates(text: string): number {
  const seen = new Set<string>();
  for (const raw of text.split(LINE_BREAK)) {
    const line = raw.trim();
    if (line === "") {
      continue;
    }
    const links = line.match(URL_PATTERN);
    if (links !== null) {
      for (const link of links) {
        seen.add("link:" + trimTrailing(link));
      }
      continue;
    }
    const name = line.replace(BULLET, "").trim();
    if (name !== "") {
      seen.add("name:" + name);
    }
  }
  return seen.size;
}

export type PasteProblem = "empty" | "tooLong" | "tooMany";

/** 보낼 수 없는 이유. 보낼 수 있으면 null이다. */
export function pasteProblem(text: string): PasteProblem | null {
  if (text.length > PASTE_TEXT_MAX) {
    return "tooLong";
  }
  const candidates = countPastedCandidates(text);
  if (candidates === 0) {
    return "empty";
  }
  return candidates > PASTE_CANDIDATE_MAX ? "tooMany" : null;
}
