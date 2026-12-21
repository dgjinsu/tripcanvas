import { useId } from "react";
import { errorMessage } from "../api/errorMessages";
import type { Place } from "../api/endpoints";
import { PIN_TEXT_MAX } from "../collab/pins";
import { PLACE_SEARCH_ATTRIBUTION } from "../places/placeSearch";
import type { PlaceSearchState } from "../places/placeSearchBox";
import { useOverseas } from "./overseasContext";

/**
 * 장소 검색(F-03). 입력하는 대로 결과 목록이 뜨고, 지도에는 점선 미리보기 핀이 뜬다.
 * 결과의 이름·주소는 화면 메모리에만 있다. 핀에는 장소 id와 검색어만 남는다(결정 0007).
 */
export function SearchBox({
  text,
  state,
  pinnedByPlace,
  onText,
  onLeave,
  onFocusPlace,
  onAdd,
  day = null,
  dayFirst = false,
  onAddToDay,
  onShowPin,
  onMore,
  onRetry,
  source = PLACE_SEARCH_ATTRIBUTION,
}: {
  text: string;
  state: PlaceSearchState;
  /** 이미 핀이 된 장소. 장소 id → 핀 id */
  pinnedByPlace: ReadonlyMap<string, string>;
  onText: (text: string) => void;
  /** 입력칸을 벗어났다 */
  onLeave?: () => void;
  /** 결과 줄을 눌렀다. 지도를 그 장소로 옮긴다 */
  onFocusPlace: (place: Place) => void;
  /** 후보로 넣는다 */
  onAdd: (place: Place) => void;
  /** 보고 있는 Day. 있으면 그 Day 동선에 바로 넣는 단추를 함께 둔다 */
  day?: number | null;
  /** 그 Day에 넣으려고 연 검색이다. Day에 넣는 단추를 파랗게 한다 */
  dayFirst?: boolean;
  onAddToDay?: (place: Place, day: number) => void;
  onShowPin: (pinId: string) => void;
  onMore: () => void;
  onRetry: () => void;
  /** 결과 아래에 적는 출처 */
  source?: string;
}) {
  const id = useId();
  // 해외 장소 검색은 한국어 이름을 모르는 곳이 많다(결정 0087).
  const overseas = useOverseas();
  const showResults = state.status !== "idle";

  return (
    <div className="search">
      <label htmlFor={`${id}-input`} className="visually-hidden">
        장소 검색
      </label>
      <input
        id={`${id}-input`}
        className="input"
        type="search"
        placeholder={
          dayFirst && day !== null
            ? `Day ${day}에 넣을 장소 이름`
            : overseas
              ? "영어나 현지 이름으로 찾기 (예: Dotonbori)"
              : "장소 이름으로 찾기 (예: 해운대 시장)"
        }
        maxLength={PIN_TEXT_MAX}
        autoComplete="off"
        value={text}
        onChange={(e) => onText(e.target.value)}
        onBlur={onLeave}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            onText("");
          }
        }}
      />
      {showResults && (
        <div className="search-results" aria-live="polite">
          {state.status === "loading" && state.places.length === 0 && (
            <p className="faint">찾는 중이에요.</p>
          )}
          {state.status === "error" && (
            <div className="notice warn">
              <span>{errorMessage(state.error)}</span>
              <button type="button" className="btn" onClick={onRetry}>
                다시 시도
              </button>
            </div>
          )}
          {state.status === "done" && state.places.length === 0 && (
            <p className="faint">
              {overseas
                ? "찾은 장소가 없어요. 영어나 현지 이름으로 적어 보세요."
                : "찾은 장소가 없어요. 동네 이름을 함께 적어 보세요."}
            </p>
          )}
          {state.places.length > 0 && (
            <ul className="result-list" aria-label="검색 결과">
              {state.places.map((place) => {
                const pinId = pinnedByPlace.get(place.placeId);
                const name = place.name ?? "이름 없는 장소";
                return (
                  <li key={place.placeId} className="result">
                    <button
                      type="button"
                      className="result-main"
                      onClick={() => onFocusPlace(place)}
                    >
                      <strong>{name}</strong>
                      <span className="faint">
                        {place.roadAddress ?? place.address ?? ""}
                      </span>
                    </button>
                    {pinId === undefined ? (
                      <span className="result-actions">
                        {day !== null && onAddToDay && (
                          <button
                            type="button"
                            className={
                              dayFirst ? "btn primary small" : "btn small"
                            }
                            aria-label={`${name} Day ${day}에 바로 넣기`}
                            title={`Day ${day} 동선에 바로 넣어요`}
                            onClick={() => onAddToDay(place, day)}
                          >
                            Day {day}에
                          </button>
                        )}
                        <button
                          type="button"
                          className={
                            dayFirst ? "btn small" : "btn primary small"
                          }
                          aria-label={`${name} 추가`}
                          title="후보에 넣어요"
                          onClick={() => onAdd(place)}
                        >
                          추가
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn small"
                        aria-label={`${name} 이미 있어요. 보기`}
                        onClick={() => onShowPin(pinId)}
                      >
                        이미 있어요
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {state.status === "done" && !state.isEnd && (
            <button type="button" className="btn link" onClick={onMore}>
              더 보기
            </button>
          )}
          <p className="attribution">{source}</p>
        </div>
      )}
    </div>
  );
}
