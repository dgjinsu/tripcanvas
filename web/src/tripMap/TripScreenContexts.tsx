import type { ReactNode } from "react";
import { OverseasContext } from "./overseasContext";
import { PlaceHoursContext, type PlaceHoursSource } from "./placeHours";

/**
 * 여행 화면 아래에 두루 주는 값. 해외 여행인지(결정 0088)와 해외 장소의 영업시간(결정 0105)이다.
 */
export function TripScreenContexts({
  overseas,
  placeHours,
  children,
}: {
  overseas: boolean;
  placeHours: PlaceHoursSource | null;
  children: ReactNode;
}) {
  return (
    <OverseasContext value={overseas}>
      <PlaceHoursContext value={placeHours}>{children}</PlaceHoursContext>
    </OverseasContext>
  );
}
