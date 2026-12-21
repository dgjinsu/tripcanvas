import { createContext, useContext } from "react";

/**
 * 지금 여행이 해외 여행인지(결정 0088). `TripMapScreen`이 준다.
 * 핀 카드, 핀 페이지, 오늘 모드가 카카오맵 대신 구글 지도와 OpenStreetMap 링크를 고르는 데 쓴다.
 */
export const OverseasContext = createContext(false);

export function useOverseas(): boolean {
  return useContext(OverseasContext);
}
