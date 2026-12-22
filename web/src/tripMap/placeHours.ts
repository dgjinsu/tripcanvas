// 해외 장소의 영업시간, 전화, 웹사이트를 화면에 잇는다(결정 0105).
// 값은 `places/placeDetails.ts`의 저장소가 받고, 영업시간 글은 `trip/openingHours.ts`가 읽는다.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  PlaceDetailsState,
  PlaceDetailsStore,
} from "../places/placeDetails";
import type { TripDay } from "../trip/days";
import {
  loadHoursParser,
  readHours,
  type HoursParser,
  type PlaceHours,
} from "../trip/openingHours";

/** 해외 여행 화면이 준다. 국내 여행, 견본, 저장본으로 연 화면은 null이다 */
export interface PlaceHoursSource {
  store: PlaceDetailsStore;
  days: readonly TripDay[];
  /** 여행의 나라. 공휴일(PH)을 찾는 데 쓴다 */
  country: string;
}

export const PlaceHoursContext = createContext<PlaceHoursSource | null>(null);

export interface PlaceFacts {
  source: PlaceHoursSource;
  state: PlaceDetailsState;
  /** 영업시간이 있고 읽는 라이브러리를 불러왔으면 있다 */
  hours: PlaceHours | null;
  /** 영업시간이 있는데 라이브러리를 불러오지 못했다. 적힌 글 그대로 보여 준다 */
  parserFailed: boolean;
}

const NO_SUBSCRIBE = () => () => {};

/** 이 장소의 값. 해외 여행 화면이 아니거나 OSM 장소가 아니면 null이다. 처음 부르면 받기 시작한다 */
export function usePlaceFacts(osm: string | undefined): PlaceFacts | null {
  const source = useContext(PlaceHoursContext);
  const store = source?.store ?? null;
  const osmId = store && osm ? osm : null;
  useEffect(() => {
    if (store && osmId) {
      store.want(osmId);
    }
  }, [store, osmId]);
  const state = useSyncExternalStore(store?.subscribe ?? NO_SUBSCRIBE, () =>
    store && osmId ? store.get(osmId) : null,
  );
  const text = state?.status === "ready" ? state.details.openingHours : null;
  const parser = useHoursParser(text !== null);
  const country = source?.country ?? null;
  const hours = useMemo(
    () =>
      parser !== null && parser !== "failed" && text !== null && country
        ? readHours(parser, text, country)
        : null,
    [parser, text, country],
  );
  if (source === null || state === null) {
    return null;
  }
  return { source, state, hours, parserFailed: parser === "failed" };
}

/** 영업시간 글을 읽는 라이브러리. 필요할 때만 불러온다 */
function useHoursParser(needed: boolean): HoursParser | "failed" | null {
  const [parser, setParser] = useState<HoursParser | "failed" | null>(null);
  useEffect(() => {
    if (!needed || parser !== null) {
      return;
    }
    let active = true;
    loadHoursParser().then(
      // 생성자는 함수다. 그대로 넘기면 React가 고치는 함수로 부른다.
      (loaded) => active && setParser(() => loaded),
      () => active && setParser("failed"),
    );
    return () => {
      active = false;
    };
  }, [needed, parser]);
  return parser;
}
