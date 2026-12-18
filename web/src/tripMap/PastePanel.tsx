import { useId, useState } from "react";
import { errorMessage } from "../api/errorMessages";
import type { Place } from "../api/endpoints";
import {
  CATEGORIES,
  isCategory,
  isWebUrl,
  PIN_TEXT_MAX,
  type Category,
} from "../collab/pins";
import { CloseButton, Notice } from "../components/ui";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { PLACE_SEARCH_ATTRIBUTION } from "../places/placeSearch";
import {
  countPastedCandidates,
  PASTE_CANDIDATE_MAX,
  PASTE_TEXT_MAX,
  pasteProblem,
} from "../places/pastedText";
import type { PhotoReview, PhotoState } from "../photos/photoReview";
import type { Address } from "../api/endpoints";
import type { LatLng } from "../geo/latLng";
import { PhotoPick, PhotoReviewStep } from "./PhotoStep";
import {
  isRowReady,
  NO_PLACES_FOUND,
  rowTitle,
  urlHost,
  type PasteReview,
  type PasteRow,
  type PasteState,
} from "./pasteReview";

/** 사진으로 넣기(결정 0076)에 넘기는 것 */
export interface PhotoPanelProps {
  state: PhotoState;
  review: PhotoReview;
  summary: string | null;
  onPick: (files: File[]) => void;
  onAdd: () => void;
  onFocusSpot: (position: LatLng) => void;
  /** 자리의 주소. 보여 주기만 한다. 렌더마다 같은 함수여야 한다 */
  findAddress: (latlng: LatLng) => Promise<Address>;
}

/** 여러 곳이 나왔을 때 처음 보여 주는 결과 수 */
const CHOICES_SHOWN = 5;

/**
 * 붙여넣기로 후보 모으기(F-11, 시안 W21-Paste, W22-PasteReview).
 * 링크와 장소 이름을 줄마다 받아 장소를 찾고, 사람이 확인한 줄만 후보 핀으로 넣는다.
 * 찾은 장소의 이름과 주소는 화면 메모리에만 있다(결정 0007).
 * 서버에 AI가 켜져 있으면 대화나 블로그 글에서 장소 이름을 뽑는 단추도 보인다(결정 0081).
 * 아래의 `사진으로 넣기`는 사진의 찍은 위치로 직접 핀 후보를 넣는다(결정 0076).
 */
export function PastePanel({
  state,
  photo,
  textAvailable = true,
  review,
  pinnedByPlace,
  pinIds,
  summary,
  aiExtract = null,
  onAdd,
  onStartPlacing,
  onFocusPlace,
  onShowPin,
  onClose,
  category = "other",
}: {
  state: PasteState;
  photo: PhotoPanelProps;
  /** 글 붙여넣기를 쓸 수 있는지. 견본 여행에서는 사진으로 넣기만 된다(결정 0068) */
  textAvailable?: boolean;
  review: PasteReview;
  /** AI로 장소 이름 뽑기를 쓸 수 있으면 한 번에 보낼 수 있는 글자 수. null이면 단추를 그리지 않는다 */
  aiExtract?: { maxLength: number } | null;
  /** 줄마다 처음 고를 카테고리. 숙소 비교에서 열면 숙소다(F-13) */
  category?: Category;
  /** 이미 핀이 된 장소. 장소 id → 핀 id */
  pinnedByPlace: ReadonlyMap<string, string>;
  /** 지금 문서에 있는 핀 id. 넣은 핀이 되돌려지거나 지워졌는지 본다 */
  pinIds: ReadonlySet<string>;
  /** 마지막으로 넣은 결과 안내 */
  summary: string | null;
  /** 체크한 줄을 핀으로 넣는다 */
  onAdd: () => void;
  /** 이 줄의 자리를 지도에서 찍기 시작한다. null이면 그만둔다 */
  onStartPlacing: (key: string | null) => void;
  onFocusPlace: (place: Place) => void;
  onShowPin: (pinId: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  return (
    <section className="card paste-panel" aria-labelledby={`${id}-title`}>
      <div className="row spread head-row panel-head">
        <h2 id={`${id}-title`} className="paste-title">
          {category === "lodging" ? "숙소 링크 붙여넣기" : "후보 모으기"}
        </h2>
        <CloseButton onClick={onClose} />
      </div>
      {photo.state.phase !== "idle" ? (
        <PhotoReviewStep
          state={photo.state}
          review={photo.review}
          pinIds={pinIds}
          summary={photo.summary}
          findAddress={photo.findAddress}
          onAdd={photo.onAdd}
          onFocusSpot={photo.onFocusSpot}
          onShowPin={onShowPin}
        />
      ) : state.phase === "review" ? (
        <ReviewStep
          state={state}
          review={review}
          pinnedByPlace={pinnedByPlace}
          pinIds={pinIds}
          summary={summary}
          onAdd={onAdd}
          onStartPlacing={onStartPlacing}
          onFocusPlace={onFocusPlace}
          onShowPin={onShowPin}
        />
      ) : (
        <>
          {textAvailable ? (
            <InputStep
              state={state}
              review={review}
              category={category}
              aiExtract={aiExtract}
            />
          ) : (
            <TextUnavailable />
          )}
          <PhotoPick onPick={photo.onPick} />
        </>
      )}
    </section>
  );
}

/** 견본 여행에서 글 붙여넣기 자리에 두는 안내(결정 0068) */
function TextUnavailable() {
  return (
    <div className="paste-unavailable">
      <p>
        링크와 장소 이름 붙여넣기는 견본에서 쓸 수 없어요. 내 여행에서는 지도,
        숙소, 블로그 링크나 장소 이름을 붙여 넣어 후보를 모아요.
      </p>
      <p className="sub">
        견본에서는 장소를 검색하거나, 지도를 우클릭하거나 길게 누르거나, 아래
        사진으로 후보를 넣어 보세요.
      </p>
    </div>
  );
}

function InputStep({
  state,
  review,
  category,
  aiExtract,
}: {
  state: PasteState;
  review: PasteReview;
  category: Category;
  aiExtract: { maxLength: number } | null;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const problem = pasteProblem(text);
  const count = countPastedCandidates(text);
  const loading = state.phase === "loading";
  const aiTooLong = aiExtract !== null && text.length > aiExtract.maxLength;
  const aiReady = aiExtract !== null && text.trim() !== "" && !aiTooLong;
  const message =
    problem === "tooLong"
      ? `한 번에 ${PASTE_TEXT_MAX.toLocaleString("ko-KR")}자까지 붙여 넣을 수 있어요.`
      : problem === "tooMany"
        ? aiReady
          ? `한 번에 ${PASTE_CANDIDATE_MAX}개까지 넣을 수 있어요. 대화나 글이면 'AI로 장소 뽑기'를 눌러 주세요.`
          : `한 번에 ${PASTE_CANDIDATE_MAX}개까지 넣을 수 있어요. 나눠서 붙여 넣어 주세요.`
        : null;
  const aiMessage =
    aiExtract !== null && aiTooLong
      ? `AI로 뽑을 글은 ${aiExtract.maxLength.toLocaleString("ko-KR")}자까지예요.`
      : null;

  return (
    <form
      className="paste-form"
      onSubmit={(event) => {
        event.preventDefault();
        review.submit(text, category);
      }}
    >
      <label htmlFor={`${id}-text`} className="field-label">
        링크나 장소 이름을 한 줄에 하나씩 붙여 넣어 주세요
      </label>
      <textarea
        id={`${id}-text`}
        className="input paste-text"
        rows={8}
        value={text}
        placeholder={
          category === "lodging"
            ? "https://hotel.example.com/...\n해운대 바다호텔"
            : "https://blog.example.com/...\n자갈치시장\n흰여울문화마을"
        }
        aria-invalid={message !== null}
        aria-describedby={`${id}-help`}
        disabled={loading}
        onChange={(event) => setText(event.target.value)}
      />
      <div id={`${id}-help`} className="paste-help">
        <span className="faint">
          지도·숙소·블로그 링크와 장소 이름 목록을 받아요.
          {aiExtract !== null &&
            " 단톡방 대화나 블로그 글은 'AI로 장소 뽑기'를 눌러요. 그때는 글이 AI(Anthropic)로 가요."}
        </span>
        <span className={message ? "field-error" : "faint"}>
          {count}/{PASTE_CANDIDATE_MAX}개 ·{" "}
          {text.length.toLocaleString("ko-KR")}/
          {PASTE_TEXT_MAX.toLocaleString("ko-KR")}자
        </span>
        {message && <span className="field-error">{message}</span>}
        {aiMessage && <span className="field-error">{aiMessage}</span>}
      </div>
      {state.error !== null && (
        <Notice tone="warn">
          {state.error === NO_PLACES_FOUND
            ? "글에서 장소 이름을 찾지 못했어요. 장소 이름을 한 줄에 하나씩 붙여 넣어 주세요."
            : errorMessage(state.error)}
        </Notice>
      )}
      <div className="row paste-submit">
        <button
          type="submit"
          className="btn primary"
          disabled={problem !== null || loading}
        >
          {loading && state.source === "paste"
            ? "링크를 읽는 중이에요"
            : "확인하기"}
        </button>
        {aiExtract !== null && (
          <button
            type="button"
            className="btn"
            disabled={!aiReady || loading}
            onClick={() => review.submitExtract(text, category)}
          >
            {loading && state.source === "ai"
              ? "AI가 장소를 찾는 중이에요"
              : "AI로 장소 뽑기"}
          </button>
        )}
      </div>
    </form>
  );
}

function ReviewStep({
  state,
  review,
  pinnedByPlace,
  pinIds,
  summary,
  onAdd,
  onStartPlacing,
  onFocusPlace,
  onShowPin,
}: {
  state: PasteState;
  review: PasteReview;
  pinnedByPlace: ReadonlyMap<string, string>;
  pinIds: ReadonlySet<string>;
  summary: string | null;
  onAdd: () => void;
  onStartPlacing: (key: string | null) => void;
  onFocusPlace: (place: Place) => void;
  onShowPin: (pinId: string) => void;
}) {
  const addable = state.rows.filter(
    (row) =>
      row.include &&
      isRowReady(row) &&
      !(row.chosen && pinnedByPlace.has(row.chosen.placeId)),
  ).length;

  return (
    <>
      <p className="sub">
        {state.source === "ai"
          ? `AI가 글에서 ${state.rows.length}곳의 이름을 뽑았어요. 맞는 곳만 체크해 주세요.`
          : `${state.rows.length}줄을 찾았어요. 확인한 줄만 후보로 넣어요.`}
      </p>
      {summary && <Notice tone="ok">{summary}</Notice>}
      <ul className="paste-rows" aria-label="붙여 넣은 줄">
        {state.rows.map((row) => (
          <PasteRowCard
            key={row.key}
            row={row}
            review={review}
            placing={state.placingKey === row.key}
            resultGone={row.result !== null && !pinIds.has(row.result.pinId)}
            pinnedId={
              row.chosen
                ? (pinnedByPlace.get(row.chosen.placeId) ?? null)
                : null
            }
            onStartPlacing={onStartPlacing}
            onFocusPlace={onFocusPlace}
            onShowPin={onShowPin}
          />
        ))}
      </ul>
      <p className="attribution">{PLACE_SEARCH_ATTRIBUTION}</p>
      <div className="row paste-foot">
        <button
          type="button"
          className="btn primary"
          disabled={addable === 0}
          onClick={onAdd}
        >
          {addable > 0 ? `${addable}곳을 후보에 추가` : "후보에 추가"}
        </button>
        <button type="button" className="btn" onClick={() => review.reset()}>
          다시 붙여 넣기
        </button>
      </div>
    </>
  );
}

function PasteRowCard({
  row,
  review,
  placing,
  resultGone,
  pinnedId,
  onStartPlacing,
  onFocusPlace,
  onShowPin,
}: {
  row: PasteRow;
  review: PasteReview;
  placing: boolean;
  /** 넣은 핀이 되돌려지거나 지워져 지금은 없다 */
  resultGone: boolean;
  /** 고른 장소가 이미 핀이면 그 핀 id */
  pinnedId: string | null;
  onStartPlacing: (key: string | null) => void;
  onFocusPlace: (place: Place) => void;
  onShowPin: (pinId: string) => void;
}) {
  const id = useId();
  const { candidate } = row;
  const title = rowTitle(row);
  const done = row.result !== null;
  const shownPin = row.result?.pinId ?? pinnedId;
  const canInclude = isRowReady(row) && pinnedId === null;
  const image = isWebUrl(candidate.imageUrl) ? candidate.imageUrl : null;
  const link = isWebUrl(candidate.url) ? candidate.url : null;

  return (
    <li className="paste-row" aria-labelledby={`${id}-title`}>
      <div className="paste-row-head">
        {!done && pinnedId === null && (
          <label className="paste-check">
            <input
              type="checkbox"
              aria-label={`${title} 넣기`}
              checked={row.include && canInclude}
              disabled={!canInclude}
              onChange={(event) =>
                review.setInclude(row.key, event.target.checked)
              }
            />
          </label>
        )}
        {image && (
          <img
            className="paste-photo"
            src={image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        )}
        <div className="paste-row-text">
          <strong id={`${id}-title`}>{title}</strong>
          {candidate.description && (
            <span className="faint paste-desc">{candidate.description}</span>
          )}
          {link && urlHost(link) !== title && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer noopener"
              className="faint"
            >
              {urlHost(link) ?? link}
            </a>
          )}
        </div>
      </div>

      {done || pinnedId !== null ? (
        <div className="paste-status inline">
          <span
            className={
              row.result?.status === "created" && !resultGone ? "ok" : "faint"
            }
          >
            {resultGone
              ? "되돌렸거나 지워져서 지금은 없어요."
              : row.result?.status === "created"
                ? "넣었어요."
                : "이미 있어요."}
          </span>
          {shownPin && !resultGone && (
            <button
              type="button"
              className="btn small"
              aria-label={`${title} 보기`}
              onClick={() => onShowPin(shownPin)}
            >
              보기
            </button>
          )}
        </div>
      ) : (
        <>
          <RowFindStatus
            row={row}
            review={review}
            onFocusPlace={onFocusPlace}
          />
          <QueryField row={row} review={review} />
          <div className="row paste-actions">
            {placing ? (
              <>
                <span className="faint" role="status">
                  지도를 우클릭하거나 길게 눌러 자리를 찍어 주세요.
                </span>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => onStartPlacing(null)}
                >
                  그만두기
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn small"
                aria-label={`${title} ${row.spot ? "다시 찍기" : "지도에서 직접 찍기"}`}
                onClick={() => onStartPlacing(row.key)}
              >
                {row.spot ? "다시 찍기" : "지도에서 직접 찍기"}
              </button>
            )}
            {isRowReady(row) && (
              <select
                className="paste-category"
                aria-label={`${title} 카테고리`}
                value={row.category}
                onChange={(event) => {
                  if (isCategory(event.target.value)) {
                    review.setCategory(row.key, event.target.value);
                  }
                }}
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_LABELS[category]}
                  </option>
                ))}
              </select>
            )}
          </div>
        </>
      )}
    </li>
  );
}

function RowFindStatus({
  row,
  review,
  onFocusPlace,
}: {
  row: PasteRow;
  review: PasteReview;
  onFocusPlace: (place: Place) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const { candidate, find } = row;

  if (row.spot) {
    return <p className="paste-status ok">지도에서 찍은 자리로 넣어요.</p>;
  }
  switch (find.type) {
    case "needsQuery":
      return (
        <p className="paste-status faint">
          {candidate.kind === "KAKAO_MAP"
            ? "카카오맵 링크예요. 장소 이름을 적으면 찾아요."
            : candidate.status === "BLOCKED"
              ? "읽을 수 없는 주소예요. 장소 이름을 적어 주세요."
              : candidate.status === "FAILED"
                ? "링크를 읽지 못했어요. 장소 이름을 적어 주세요."
                : "찾을 이름이 없어요. 장소 이름을 적어 주세요."}
        </p>
      );
    case "searching":
      return <p className="paste-status faint">찾는 중이에요.</p>;
    case "error":
      return (
        <div className="paste-status warn">
          <span>{errorMessage(find.error)}</span>
          <button
            type="button"
            className="btn small"
            aria-label={`${rowTitle(row)} 다시 찾기`}
            onClick={() => review.search(row.key)}
          >
            다시 찾기
          </button>
        </div>
      );
    case "none":
      return (
        <p className="paste-status warn">
          {candidate.kind === "KAKAO_MAP" && candidate.kakaoPlaceId
            ? "이 이름으로는 링크의 장소가 나오지 않았어요. 다른 이름으로 찾거나 지도에서 찍어 주세요."
            : "찾은 장소가 없어요. 다른 이름으로 찾거나 지도에서 찍어 주세요."}
        </p>
      );
    case "found": {
      const single = find.places.length === 1;
      const shown = showAll ? find.places : find.places.slice(0, CHOICES_SHOWN);
      return (
        <div className="paste-status">
          <span className={row.chosen ? "ok" : "faint"}>
            {single
              ? "찾았어요."
              : row.byName
                ? `${find.places.length}곳 가운데 이름이 같은 곳을 골랐어요. 아니면 바꿔 주세요.`
                : row.chosen
                  ? `${find.places.length}곳 가운데 하나를 골랐어요.`
                  : `${find.places.length}곳이 나왔어요. 하나를 골라 주세요.`}
          </span>
          <ul className="paste-choices" aria-label="찾은 장소">
            {shown.map((place) => (
              <li key={place.placeId}>
                <label className="paste-choice">
                  {!single && (
                    <input
                      type="radio"
                      name={`choice-${row.key}`}
                      checked={row.chosen?.placeId === place.placeId}
                      onChange={() => {
                        review.choose(row.key, place.placeId);
                        onFocusPlace(place);
                      }}
                    />
                  )}
                  <span className="paste-choice-text">
                    {/* 하나만 나왔고 줄 제목과 같으면 이름을 두 번 적지 않는다 */}
                    {!(single && place.name === rowTitle(row)) && (
                      <strong>{place.name ?? "이름 없는 장소"}</strong>
                    )}
                    <span className="faint">
                      {place.roadAddress ?? place.address ?? ""}
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  className="btn link small"
                  aria-label={`${place.name ?? "이름 없는 장소"} 지도에서 보기`}
                  onClick={() => onFocusPlace(place)}
                >
                  지도
                </button>
              </li>
            ))}
          </ul>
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
      );
    }
  }
}

function QueryField({ row, review }: { row: PasteRow; review: PasteReview }) {
  const id = useId();
  return (
    <form
      className="paste-query"
      onSubmit={(event) => {
        event.preventDefault();
        review.search(row.key);
      }}
    >
      <label htmlFor={`${id}-query`} className="visually-hidden">
        {rowTitle(row)} 찾을 이름
      </label>
      <input
        id={`${id}-query`}
        className="input small"
        type="search"
        placeholder="장소 이름으로 찾기"
        maxLength={PIN_TEXT_MAX}
        autoComplete="off"
        value={row.query}
        onChange={(event) => review.setQuery(row.key, event.target.value)}
      />
      <button
        type="submit"
        className="btn small"
        aria-label={`${rowTitle(row)} 찾기`}
        disabled={row.query.trim() === "" || row.find.type === "searching"}
      >
        찾기
      </button>
    </form>
  );
}
