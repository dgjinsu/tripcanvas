import { createContext } from "react";
import type { PinLink } from "./pinLink";

/** 목록 줄이 지도 핀과 이어지는 저장소. 없으면(보드, 시험) 줄은 잇지 않는다 */
export const PinLinkContext = createContext<PinLink | null>(null);
