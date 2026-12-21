import { useId, useMemo, useState } from "react";
import { errorMessage } from "../api/errorMessages";
import type { Place } from "../api/endpoints";
import { CATEGORIES, PIN_TEXT_MAX, type Category } from "../collab/pins";
import { CategoryIcon } from "../map/CategoryIcon";
import { MapCanvas } from "../map/MapCanvas";
import { loadWorldMap } from "../map/loadWorldMap";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { PinLayer } from "../map/PinLayer";
import type { PinView } from "../map/pinView";
import { PLACE_SEARCH_ATTRIBUTION } from "../places/placeSearch";
import type { PasteReview, PasteRow } from "../tripMap/pasteReview";

/** 여러 곳이 나왔을 때 처음 보여 주는 결과 수 */
const CHOICES_SHOWN = 5;
const PLACE_LEVEL = 4;

/** 찾은 위치와 카테고리. 못 찾았거나 다른 곳이면 이름을 고쳐 다시 찾는다 */
export function SharePlace({
  row,
  review,
  attribution = PLACE_SEARCH_ATTRIBUTION,
}: {
  row: PasteRow;
  review: PasteReview;
  /** 검색 결과 아래에 적는 출처. 해외 여행이면 OpenStreetMap이다(결정 0087) */
  attribution?: string;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const { chosen } = row;
  const open = editing || chosen === null;

  return (
    <>
      <section className="share-place" aria-labelledby={`${id}-place`}>
        <div className="row spread">
          <h2 id={`${id}-place`} className="share-label">
            찾은 위치
          </h2>
          {!open && (
            <button
              type="button"
              className="btn link"
              onClick={() => setEditing(true)}
            >
              다른 곳이에요
            </button>
          )}
        </div>

        {chosen !== null && (
          <>
            <PlaceMap
              key={chosen.placeId}
              place={chosen}
              category={row.category}
            />
            <p className="share-found">
              <strong>{placeName(chosen)}</strong>
              <span className="faint">{placeAddress(chosen)}</span>
            </p>
            {row.byName && row.find.type === "found" && (
              <p className="sub" role="status">
                {row.find.places.length}곳 가운데 이름이 같은 곳을 골랐어요.
                아니면 바꿔 주세요.
              </p>
            )}
          </>
        )}

        {open && (
          <>
            <FindStatus row={row} review={review} />
            <form
              className="share-query"
              onSubmit={(event) => {
                event.preventDefault();
                setEditing(false);
                review.search(row.key);
              }}
            >
              <label htmlFor={`${id}-query`} className="share-label">
                장소 이름
              </label>
              <div className="share-query-row">
                <input
                  id={`${id}-query`}
                  className="input"
                  type="search"
                  placeholder="예: 광안리해수욕장"
                  maxLength={PIN_TEXT_MAX}
                  autoComplete="off"
                  value={row.query}
                  onChange={(event) =>
                    review.setQuery(row.key, event.target.value)
                  }
                />
                <button
                  type="submit"
                  className="btn"
                  disabled={
                    row.query.trim() === "" || row.find.type === "searching"
                  }
                >
                  찾기
                </button>
              </div>
            </form>
            <p className="faint">
              지도에 직접 찍으려면 여행 화면의 붙여넣기를 써 주세요.
            </p>
          </>
        )}
        <p className="attribution">{attribution}</p>
      </section>

      <section className="share-place" aria-labelledby={`${id}-category`}>
        <h2 id={`${id}-category`} className="share-label">
          카테고리
        </h2>
        <div
          className="share-categories"
          role="group"
          aria-labelledby={`${id}-category`}
        >
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={row.category === category}
              onClick={() => review.setCategory(row.key, category)}
            >
              <CategoryIcon category={category} />
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

function placeName(place: Place): string {
  return place.name ?? "이름 없는 장소";
}

function placeAddress(place: Place): string {
  return place.roadAddress ?? place.address ?? "";
}

function PlaceMap({ place, category }: { place: Place; category: Category }) {
  const { lat, lng } = place;
  const name = placeName(place);
  const pins = useMemo(
    (): PinView[] => [
      {
        id: "share-preview",
        position: { lat, lng },
        category,
        label: name,
        kind: "preview",
      },
    ],
    [lat, lng, category, name],
  );
  return (
    <div className="share-map">
      <MapCanvas
        // 해외 장소는 MapLibre 지도에 그린다(결정 0087). 지도를 바꾸면 새로 띄운다.
        key={place.osm ? "world" : "kakao"}
        {...(place.osm ? { loadMap: loadWorldMap } : {})}
        initialView={{ center: { lat, lng }, level: PLACE_LEVEL }}
        // 화면을 내리려고 쓸어 올릴 때 지도가 대신 움직이지 않게 한다.
        onReady={(map) => map?.setDraggable(false)}
      >
        {(map) => <PinLayer map={map} pins={pins} />}
      </MapCanvas>
    </div>
  );
}

function FindStatus({ row, review }: { row: PasteRow; review: PasteReview }) {
  const [showAll, setShowAll] = useState(false);
  const { candidate, find } = row;
  switch (find.type) {
    case "needsQuery":
      return (
        <p className="sub" role="status">
          {candidate.kind === "KAKAO_MAP"
            ? "카카오맵 링크예요. 장소 이름을 확인하고 찾기를 눌러 주세요."
            : candidate.status === "BLOCKED"
              ? "읽을 수 없는 주소예요. 장소 이름을 적어 주세요."
              : candidate.status === "FAILED"
                ? "링크를 읽지 못했어요. 장소 이름을 적어 주세요."
                : "찾을 이름이 없어요. 장소 이름을 적어 주세요."}
        </p>
      );
    case "searching":
      return (
        <p className="sub" role="status">
          찾는 중이에요.
        </p>
      );
    case "error":
      return (
        <div className="share-warn" role="status">
          <span>{errorMessage(find.error, "trip")}</span>
          <button
            type="button"
            className="btn small"
            onClick={() => review.search(row.key)}
          >
            다시 찾기
          </button>
        </div>
      );
    case "none":
      return (
        <p className="share-warn" role="status">
          {candidate.kind === "KAKAO_MAP" && candidate.kakaoPlaceId
            ? "이 이름으로는 링크의 장소가 나오지 않았어요. 다른 이름으로 찾아 주세요."
            : "찾은 장소가 없어요. 이름을 고쳐 다시 찾아 주세요."}
        </p>
      );
    case "found": {
      if (find.places.length === 1) {
        return null;
      }
      const shown = showAll ? find.places : find.places.slice(0, CHOICES_SHOWN);
      return (
        <fieldset className="plain">
          <legend className="sub">
            {find.places.length}곳이 나왔어요. 하나를 골라 주세요.
          </legend>
          <div className="share-trips">
            {shown.map((place) => (
              <label key={place.placeId} className="pick">
                <input
                  type="radio"
                  name="share-place"
                  checked={row.chosen?.placeId === place.placeId}
                  onChange={() => review.choose(row.key, place.placeId)}
                />
                <span className="share-found">
                  <strong>{placeName(place)}</strong>
                  <span className="faint">{placeAddress(place)}</span>
                </span>
              </label>
            ))}
            {!showAll && find.places.length > CHOICES_SHOWN && (
              <button
                type="button"
                className="btn link"
                onClick={() => setShowAll(true)}
              >
                {find.places.length - CHOICES_SHOWN}곳 더 보기
              </button>
            )}
          </div>
        </fieldset>
      );
    }
  }
}
