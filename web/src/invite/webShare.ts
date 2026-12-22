// 휴대폰의 공유하기(Web Share API, 결정 0107).

export interface ShareTarget {
  share?: (data: ShareData) => Promise<void>;
}

/** 이 브라우저에 공유하기가 있는지 */
export function canWebShare(target: ShareTarget = navigator): boolean {
  return typeof target.share === "function";
}

/**
 * 공유하기 창을 연다. 보냈으면 "shared", 사람이 닫았으면 "cancelled", 그 밖에 실패면 "failed"다.
 * 닫은 것은 알리지 않으려고 나눈다.
 */
export async function webShare(
  data: ShareData,
  target: ShareTarget = navigator,
): Promise<"shared" | "cancelled" | "failed"> {
  if (typeof target.share !== "function") {
    return "failed";
  }
  try {
    await target.share(data);
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError"
      ? "cancelled"
      : "failed";
  }
}
