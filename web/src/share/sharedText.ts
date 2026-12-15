import { isWebUrl } from "../collab/pins";
import { normalizePlaceQuery } from "../places/placeSearch";
import { titleQuery } from "../tripMap/pasteReview";

// 휴대폰의 공유하기로 받은 글을 읽는다(F-11, 시안 M09-Share, 결정 0039).
//
// 매니페스트의 share_target이 `/share?title=...&text=...&url=...`로 연다. 어느 칸에 링크가 오는지는 앱마다 다르다.
// 안드로이드는 `url`을 비워 두고 `text`에 링크를 넣는 일이 많다. 그래서 세 칸을 모두 본다.
// 누구나 이 주소를 만들어 보낼 수 있으므로 믿을 수 없는 입력이다. 링크는 http·https만 받고 글로만 그린다.

export interface SharedContent {
  /** 공유받은 첫 링크. http·https가 아니거나 너무 길면 버린다 */
  link: string | null;
  /** 링크를 뺀 글에서 고른 장소 이름 후보. 링크에서 이름을 못 읽었을 때 입력칸에 채운다 */
  name: string | null;
  /**
   * `[네이버 지도]`처럼 지도 앱이 만든 글이다. 다음 줄이 장소 이름이다.
   * 지도 링크의 페이지 제목은 "네이버 지도"뿐이라서 이름을 먼저 쓴다.
   */
  fromMapApp: boolean;
}

/** 칸마다 이만큼만 읽는다. 공유 글은 짧고, 주소로 온 긴 글을 다 훑을 까닭이 없다 */
const FIELD_MAX = 10_000;

const URL_PATTERN = /https?:\/\/[^\s<>"]+/gi;
const MAP_APP_TAG = /^\s*\[[^\]]*(?:지도|맵|map)[^\]]*\]/i;
/** 장소 이름이 아니라 지도 앱 이름뿐인 줄 */
const MAP_APP_NAME =
  /^(?:카카오\s?맵|네이버\s?지도|구글\s?지도|google\s?(?:maps|지도))$/i;
const LEADING_TAG = /^\s*\[[^\]]*\]\s*/;

/** 주소에서 공유 글을 읽는다. 받은 것이 없으면 null이다 */
export function readSharedContent(
  params: Pick<URLSearchParams, "get">,
): SharedContent | null {
  const field = (key: string) => (params.get(key) ?? "").slice(0, FIELD_MAX);
  const title = field("title");
  const text = field("text");
  const link =
    firstLink(field("url")) ?? firstLink(text) ?? firstLink(title) ?? null;
  // 지도 앱과 이름만 보낸 글은 text에, 브라우저가 보낸 페이지 제목은 title에 이름이 있다.
  const name = firstName(text) ?? firstName(titleQuery(title));
  if (link === null && name === null) {
    return null;
  }
  return {
    link,
    name,
    fromMapApp: MAP_APP_TAG.test(text) || MAP_APP_TAG.test(title),
  };
}

/** 서버 미리보기에 보낼 글. 링크가 있으면 링크만, 없으면 장소 이름이다 */
export function previewText(shared: SharedContent): string {
  return shared.link ?? shared.name ?? "";
}

function firstLink(text: string): string | undefined {
  for (const [found] of text.matchAll(URL_PATTERN)) {
    const link = trimTrailing(found);
    if (isWebUrl(link)) {
      return link;
    }
  }
  return undefined;
}

/** 링크와 앞의 `[앱 이름]`을 뺀 첫 줄. 검색어로 쓸 수 있게 100자에서 자른다 */
function firstName(text: string): string | null {
  for (const line of text.split(/[\r\n]+/)) {
    const name = normalizePlaceQuery(
      line.replace(URL_PATTERN, " ").replace(LEADING_TAG, ""),
    );
    // 글자나 숫자가 하나도 없는 줄("-", "...")은 이름이 아니다.
    if (
      name !== null &&
      /[\p{L}\p{N}]/u.test(name) &&
      !MAP_APP_NAME.test(name)
    ) {
      return name;
    }
  }
  return null;
}

/** 문장 끝의 부호와 짝이 없는 닫는 괄호를 뗀다. 서버가 붙여 넣은 글에서 링크를 떼는 방법과 같다 */
function trimTrailing(link: string): string {
  let result = link;
  for (;;) {
    const last = result.at(-1);
    if (last === undefined) {
      return result;
    }
    const unpaired =
      (last === ")" && count(result, "(") < count(result, ")")) ||
      (last === "]" && count(result, "[") < count(result, "]"));
    if (!unpaired && !".,;:!?'".includes(last)) {
      return result;
    }
    result = result.slice(0, -1);
  }
}

function count(value: string, char: string): number {
  return value.split(char).length - 1;
}
