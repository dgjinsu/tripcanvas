import type { SavedTrip } from "../offline/savedTrips";
import { useState } from "react";
import { groupTrips } from "../trip/tripList";
import { TripSections } from "./TripCard";

/**
 * 인터넷이 없을 때 첫 화면에 보이는 이 기기의 여행(결정 0077).
 * 부르는 쪽이 `listOpenableSavedTrips`로 열 수 있는 것만 골라 넘긴다.
 */
export function SavedTrips({ saved }: { saved: readonly SavedTrip[] }) {
  // 오늘은 여행마다 그 여행지의 시간대로 센다(결정 0095). 화면을 연 때로 센다.
  const [now] = useState(() => Date.now());
  // 나간 사람과 내보낸 사람은 카드에 그리지 않는다. 그 색을 새 사람이 쓸 수 있다(결정 0091).
  const byId = new Map(
    saved.map((s) => [
      s.trip.id,
      s.participants.filter((p) => p.removed !== true),
    ]),
  );
  const title = "이 기기에 저장된 여행";
  return (
    <section className="joined-trips" aria-label={title}>
      <h1 className="page-title">{title}</h1>
      <p className="sub">
        인터넷이 없어 이 기기에서 연 적 있는 여행만 보여 줘요.
      </p>
      <TripSections
        trips={groupTrips(
          saved.map((s) => s.trip),
          now,
        )}
        now={now}
        label={title}
        card={(trip) => ({ participants: byId.get(trip.id) ?? [] })}
      />
    </section>
  );
}
