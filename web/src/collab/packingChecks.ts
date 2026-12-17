import type * as Y from "yjs";
import { EACH, type PackingItem } from "./packing";
import { tripMaps } from "./tripDoc";

/** 준비물을 챙겼다는 체크 하나. 시각은 모양이 틀리면 null이다 */
export interface PackingCheck {
  itemId: string;
  text: string;
  by: string;
  at: number | null;
}

function readAt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * 누가 언제 챙겼는지(결정 0060, 0067). `items`는 같은 문서에서 읽은 `readPacking`의 결과다.
 * 지금 종류(함께, 각자)에 맞는 체크만 있다. 체크한 사람을 모르는 값은 뺀다.
 */
export function readPackingChecks(
  doc: Y.Doc,
  items: readonly PackingItem[],
): PackingCheck[] {
  const { packingChecks } = tripMaps(doc);
  return items.flatMap(({ id: itemId, text, assignee, packed, packedBy }) => {
    if (assignee === EACH) {
      return packedBy.map((by) => ({
        itemId,
        text,
        by,
        at: readAt(packingChecks.get(`${itemId}:${by}`)),
      }));
    }
    if (!packed?.by) {
      return [];
    }
    const value = packingChecks.get(itemId) as { at?: unknown } | undefined;
    return [{ itemId, text, by: packed.by, at: readAt(value?.at) }];
  });
}
