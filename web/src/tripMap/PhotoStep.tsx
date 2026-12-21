import { useEffect, useId, useRef, useState } from "react";
import type { Address } from "../api/endpoints";
import { CATEGORIES, isCategory, PIN_TEXT_MAX } from "../collab/pins";
import { Notice } from "../components/ui";
import type { LatLng } from "../geo/latLng";
import { CATEGORY_LABELS } from "../map/pinIcons";
import {
  isPhotoRowReady,
  photoNotes,
  type PhotoReview,
  type PhotoRow,
  type PhotoSource,
  type PhotoState,
} from "../photos/photoReview";
import { photoTakenText } from "../photos/photoSpots";

/** 고를 수 있는 사진 형식. HEIC·HEIF도 찍은 위치를 읽는다(결정 0084) */
const PHOTO_ACCEPT = "image/jpeg,image/heic,image/heif,.jpg,.jpeg,.heic,.heif";

/** 붙여넣기 패널 아래의 `사진으로 넣기`(결정 0076). 사진은 이 기기에서 위치와 찍은 날만 읽는다 */
export function PhotoPick({ onPick }: { onPick: (files: File[]) => void }) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="photo-pick" aria-labelledby={`${id}-title`} role="group">
      <strong id={`${id}-title`}>사진으로 넣기</strong>
      <p className="faint">
        찍은 위치에 핀 후보를 넣어요. 사진은 올리지 않고 이 기기에서 위치와 찍은
        날만 읽어요.
      </p>
      <button
        type="button"
        className="btn"
        onClick={() => input.current?.click()}
      >
        사진 고르기
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={PHOTO_ACCEPT}
        aria-label="사진 파일"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // 같은 사진을 다시 골라도 change가 오게 비운다.
          event.target.value = "";
          if (files.length > 0) {
            onPick(files);
          }
        }}
      />
    </div>
  );
}

/**
 * 사진에서 찾은 자리를 확인하고 고른 것만 넣는다.
 * 공유받은 사진 화면(결정 0083)에는 지도가 없고 넣기 단추가 아래에 따로 있다.
 * 그때는 `onAdd`, `onFocusSpot`, `onShowPin`을 넘기지 않고 `source`를 `share`로 준다
 */
export function PhotoReviewStep({
  state,
  review,
  pinIds,
  summary,
  findAddress,
  source = "pick",
  onAdd,
  onFocusSpot,
  onShowPin,
}: {
  state: PhotoState;
  review: PhotoReview;
  /** 지금 문서에 있는 핀 id. 넣은 핀이 되돌려지거나 지워졌는지 본다 */
  pinIds: ReadonlySet<string>;
  summary: string | null;
  /** 자리의 주소. 보여 주기만 한다(결정 0007). 렌더마다 같은 함수여야 한다 */
  findAddress: (latlng: LatLng) => Promise<Address>;
  /** 사진이 어디서 왔는가. 넣지 못한 사진의 안내가 다르다 */
  source?: PhotoSource;
  onAdd?: () => void;
  onFocusSpot?: (position: LatLng) => void;
  onShowPin?: (pinId: string) => void;
}) {
  if (state.phase === "reading") {
    return (
      <p className="sub" role="status">
        사진 {state.picked}장을 읽는 중이에요.
      </p>
    );
  }
  const addable = state.rows.filter(isPhotoRowReady).length;
  const notes = photoNotes(state, source);
  return (
    <>
      <p className="sub">
        {state.rows.length > 0
          ? `사진 ${state.picked}장에서 ${state.rows.length}곳을 찾았어요. 고른 곳만 후보로 넣어요.`
          : `사진 ${state.picked}장에서 넣을 수 있는 곳을 찾지 못했어요.`}
      </p>
      {summary && <Notice tone="ok">{summary}</Notice>}
      {notes.length > 0 && (
        <Notice tone="warn">
          {notes.map((note) => (
            <span key={note} className="photo-note">
              {note}
            </span>
          ))}
        </Notice>
      )}
      {state.rows.length > 0 && (
        <ul className="paste-rows" aria-label="사진에서 찾은 곳">
          {state.rows.map((row, index) => (
            <PhotoRowCard
              key={row.key}
              row={row}
              label={`${index + 1}번째 곳`}
              review={review}
              resultGone={row.result !== null && !pinIds.has(row.result.pinId)}
              findAddress={findAddress}
              onFocusSpot={onFocusSpot}
              onShowPin={onShowPin}
            />
          ))}
        </ul>
      )}
      {onAdd !== undefined && (
        <div className="row paste-foot">
          {state.rows.length > 0 && (
            <button
              type="button"
              className="btn primary"
              disabled={addable === 0}
              onClick={onAdd}
            >
              {addable > 0 ? `${addable}곳을 후보에 추가` : "후보에 추가"}
            </button>
          )}
          <button type="button" className="btn" onClick={() => review.reset()}>
            다른 사진 고르기
          </button>
        </div>
      )}
    </>
  );
}

function PhotoRowCard({
  row,
  label,
  review,
  resultGone,
  findAddress,
  onFocusSpot,
  onShowPin,
}: {
  row: PhotoRow;
  /** 줄마다 다른 이름. 이름 칸이 같거나 비어도 단추를 알아듣게 한다 */
  label: string;
  review: PhotoReview;
  resultGone: boolean;
  findAddress: (latlng: LatLng) => Promise<Address>;
  onFocusSpot?: (position: LatLng) => void;
  onShowPin?: (pinId: string) => void;
}) {
  const id = useId();
  const address = useAddress(row.position, findAddress);
  const taken = photoTakenText(row.takenAt);
  const done = row.result !== null;

  return (
    <li className="paste-row" aria-labelledby={`${id}-title`}>
      <div className="paste-row-head">
        {!done && (
          <label className="paste-check">
            <input
              type="checkbox"
              aria-label={`${label} 넣기`}
              checked={row.include}
              onChange={(event) =>
                review.setInclude(row.key, event.target.checked)
              }
            />
          </label>
        )}
        <div className="paste-row-text">
          <strong id={`${id}-title`}>
            {label} · 사진 {row.count}장
          </strong>
          {taken && <span className="faint">{taken}</span>}
          <span className="faint photo-address">
            {address === undefined
              ? "주소를 찾는 중이에요."
              : (address ?? "주소를 찾지 못했어요.")}
          </span>
        </div>
        {onFocusSpot !== undefined && (
          <button
            type="button"
            className="btn link small photo-map"
            aria-label={`${label} 지도에서 보기`}
            onClick={() => onFocusSpot(row.position)}
          >
            지도
          </button>
        )}
      </div>

      {done ? (
        <div className="paste-status inline">
          <span className={resultGone ? "faint" : "ok"}>
            {resultGone ? "되돌렸거나 지워져서 지금은 없어요." : "넣었어요."}
          </span>
          {!resultGone && row.result && onShowPin !== undefined && (
            <button
              type="button"
              className="btn small"
              aria-label={`${label} 보기`}
              onClick={() => row.result && onShowPin(row.result.pinId)}
            >
              보기
            </button>
          )}
        </div>
      ) : (
        <div className="row paste-actions">
          <label htmlFor={`${id}-name`} className="visually-hidden">
            {label} 이름
          </label>
          <input
            id={`${id}-name`}
            className="input small photo-name"
            placeholder="이름 없는 장소"
            maxLength={PIN_TEXT_MAX}
            autoComplete="off"
            value={row.name}
            onChange={(event) => review.setName(row.key, event.target.value)}
          />
          <select
            className="paste-category"
            aria-label={`${label} 카테고리`}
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
        </div>
      )}
    </li>
  );
}

/**
 * 자리의 주소를 한 번 찾는다. 찾는 중이면 undefined, 못 찾았으면 null이다.
 * 카카오에서 받은 주소라 이 화면의 메모리에만 둔다(결정 0007).
 */
function useAddress(
  position: LatLng,
  findAddress: (latlng: LatLng) => Promise<Address>,
): string | null | undefined {
  const { lat, lng } = position;
  const [found, setFound] = useState<{
    key: string;
    text: string | null;
  } | null>(null);
  const key = `${lat},${lng}`;
  useEffect(() => {
    let live = true;
    findAddress({ lat, lng }).then(
      (address) => {
        if (live) {
          setFound({ key, text: address.roadAddress ?? address.address });
        }
      },
      () => {
        if (live) {
          setFound({ key, text: null });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [findAddress, lat, lng, key]);
  return found?.key === key ? found.text : undefined;
}
