// 1박 가격(원)을 읽고 쓰는 글. 사람이 적는 값이라 "14만", "140,000원", "14.5만 원"을 모두 받는다.
// React와 Yjs를 가져오지 않는다.
import { isPrice } from "../collab/pins";

/** 가격 글. 만 원 단위가 있으면 "14만 원", "14만 5,000원", 아니면 "9,000원"이다 */
export function formatWon(won: number): string {
  const man = Math.floor(won / 10_000);
  const rest = won % 10_000;
  if (man === 0) {
    return `${rest.toLocaleString("ko-KR")}원`;
  }
  const head = `${man.toLocaleString("ko-KR")}만`;
  return rest === 0
    ? `${head} 원`
    : `${head} ${rest.toLocaleString("ko-KR")}원`;
}

/**
 * 사람이 적은 가격 글을 원으로 바꾼다. 빈 글은 null(가격을 지운다)이다.
 * 쉼표, 공백, 끝의 "원"은 무시한다. "만"이 붙으면 만 원 단위다. 읽을 수 없거나 범위 밖이면 undefined다.
 */
export function parseWon(text: string): number | null | undefined {
  const cleaned = text.replace(/[\s,]/g, "").replace(/원$/, "");
  if (cleaned === "") {
    return null;
  }
  const match = /^(\d+(?:\.\d+)?)(만)?(\d+)?$/.exec(cleaned);
  if (!match) {
    return undefined;
  }
  const [, head, man, tail] = match;
  let won: number;
  if (man) {
    won = Math.round(Number(head) * 10_000) + Number(tail ?? 0);
    if (tail !== undefined && Number(tail) >= 10_000) {
      return undefined;
    }
  } else {
    if (tail !== undefined || head!.includes(".")) {
      return undefined;
    }
    won = Number(head);
  }
  return isPrice(won) ? won : undefined;
}
