import { useCallback, useState } from "react";
import { errorMessage } from "../api/errorMessages";
import { archiveTrip, unarchiveTrip, type Trip } from "../api/endpoints";
import { hasFinalConsonant } from "../text/korean";
import { isArchived } from "../trip/tripList";

export interface ArchiveNotice {
  tone: "ok" | "danger";
  text: string;
}

/**
 * 내 여행 목록의 `보관하기`와 `되돌리기`(결정 0108).
 * 끝나면 서버가 돌려준 보관 시각을 `onChanged`로 넘긴다. 되돌렸으면 null이다.
 * 카드가 다른 묶음으로 옮겨 가므로 무엇을 했는지 목록 위에 알린다.
 */
export function useTripArchive(
  onChanged: (tripId: string, archivedAt: string | null) => void,
) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [notice, setNotice] = useState<ArchiveNotice | null>(null);

  const toggle = useCallback(
    async (trip: Trip) => {
      const archiving = !isArchived(trip);
      setBusy((current) => new Set(current).add(trip.id));
      setNotice(null);
      try {
        const updated = await (archiving ? archiveTrip : unarchiveTrip)(
          trip.id,
        );
        // 되돌린 여행은 응답에 archivedAt이 없다. 빈 값을 넘겨 옛 값이 남지 않게 한다.
        onChanged(trip.id, updated.archivedAt ?? null);
        setNotice({
          tone: "ok",
          text: archiving
            ? `${quoted(trip.title)} 보관했어요. 아래 ‘보관한 여행’에 접어 뒀어요.`
            : `${quoted(trip.title)} 목록으로 되돌렸어요.`,
        });
      } catch (error) {
        setNotice({ tone: "danger", text: errorMessage(error, "manage") });
      } finally {
        setBusy((current) => {
          const next = new Set(current);
          next.delete(trip.id);
          return next;
        });
      }
    },
    [onChanged],
  );

  return { busy, notice, toggle };
}

/** `‘부산 여행’을`, `‘제주’를` */
function quoted(title: string): string {
  return `‘${title}’${hasFinalConsonant(title) ? "을" : "를"}`;
}
