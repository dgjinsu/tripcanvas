import * as Y from "yjs";
import {
  createPins,
  newPinPlaceKey,
  pinPlaceKey,
  readPins,
  type NewPin,
  type PinWriteContext,
} from "./pins";

// 붙여넣기로 모은 후보를 핀으로 넣는다(F-11, 결정 0024).
//
// 같은 카카오 장소 id의 핀이 이미 있으면 새로 만들지 않고 "이미 있음"으로 돌려준다.
// 해외 장소 검색으로 찾은 후보는 OpenStreetMap 장소 id로 같은 일을 한다(결정 0088).
// 이 판단은 내 문서만 보고 한다. 연결이 끊긴 두 사람이 같은 장소를 동시에 넣으면 핀이 둘 생긴다.
// 합친 뒤에 하나를 자동으로 지우지 않는다. 두 핀에 이미 표나 메모가 붙었을 수 있고,
// 읽고 판단해서 자동으로 쓰면 두 화면에서 겹쳐 일어난다(docs/realtime.md 원칙 7).
// 같은 장소의 핀이 둘이어도 다시 찾기는 함께 쓰고(결정 0020), 사람이 하나를 지우면 된다.

export type CandidateResult =
  /** 새 핀을 만들었다 */
  | { status: "created"; pinId: string }
  /** 같은 카카오 장소의 핀이 이미 있어 만들지 않았다. 먼저 만든 핀이다 */
  | { status: "exists"; pinId: string };

/**
 * 장소 id → 그 장소의 첫 핀 id. 목록 순서(만든 시각 순)에서 먼저 나온 핀이다.
 * 장소 id는 카카오 장소 id나 OpenStreetMap 장소 id다(`pinPlaceKey`).
 */
export function pinsByPlaceId(doc: Y.Doc): Map<string, string> {
  const byPlace = new Map<string, string>();
  for (const pin of readPins(doc)) {
    const key = pinPlaceKey(pin);
    if (key !== null && !byPlace.has(key)) {
      byPlace.set(key, pin.id);
    }
  }
  return byPlace;
}

/**
 * 후보들을 한 트랜잭션에서 핀으로 만든다. 되돌리기 한 번에 이번에 만든 핀이 모두 사라진다.
 * 카카오 후보와 해외 장소 후보는 같은 장소 id의 핀이 문서에 있거나 앞 후보와 같으면 만들지 않는다.
 * 그 밖의 직접 찍은 후보는 늘 만든다. 결과는 받은 순서와 같다.
 * 하나라도 입력이 잘못되면 아무것도 쓰지 않고 RangeError를 던진다.
 */
export function addCandidates(
  doc: Y.Doc,
  candidates: readonly NewPin[],
  ctx: PinWriteContext,
): CandidateResult[] {
  // 읽기와 쓰기 사이에 다른 변경이 끼지 않는다. 받은 변경도 이 함수가 끝난 뒤에 적용된다.
  const known = pinsByPlaceId(doc);
  const fresh: NewPin[] = [];
  /** 결과 자리마다 이미 있는 핀 id, 또는 새로 만들 핀의 fresh 안 번호 */
  const plan: ({ exists: string } | { index: number })[] = [];
  /** 이번에 새로 만드는 장소 id → fresh 안 번호 */
  const batch = new Map<string, number>();

  for (const candidate of candidates) {
    const placeId = newPinPlaceKey(candidate);
    if (placeId !== null) {
      const existing = known.get(placeId);
      if (existing !== undefined) {
        plan.push({ exists: existing });
        continue;
      }
      const earlier = batch.get(placeId);
      if (earlier !== undefined) {
        plan.push({ index: -1 - earlier });
        continue;
      }
      batch.set(placeId, fresh.length);
    }
    plan.push({ index: fresh.length });
    fresh.push(candidate);
  }

  const ids = createPins(doc, fresh, ctx);
  return plan.map((step) => {
    if ("exists" in step) {
      return { status: "exists", pinId: step.exists };
    }
    // 음수는 이번에 앞에서 만든 같은 장소의 핀이다.
    return step.index >= 0
      ? { status: "created", pinId: ids[step.index] as string }
      : { status: "exists", pinId: ids[-1 - step.index] as string };
  });
}
