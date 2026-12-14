import { useEffect, useId, useState } from "react";
import type { Address, Participant, Place } from "../api/endpoints";
import {
  CATEGORIES,
  PIN_TEXT_MAX,
  type Category,
  type Pin,
} from "../collab/pins";
import type { LatLng } from "../geo/latLng";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import type { PinLocated } from "./pinViews";

/**
 * 핀 카드(F-05). 이름, 카테고리, 메모를 고치고 핀을 지운다.
 * 카카오 핀의 주소·전화는 화면이 다시 찾은 값이고, 직접 핀의 주소는 좌표로 찾은 값이다. 둘 다 저장하지 않는다(결정 0007).
 */
export function PinCard({
  pin,
  label,
  place,
  located,
  participants,
  canEdit,
  findAddress,
  onRename,
  onMemo,
  onCategory,
  onDelete,
  onClose,
}: {
  pin: Pin;
  /** 지도와 목록에 보이는 이름 */
  label: string;
  /** 카카오 핀이고 찾았으면 그 장소 */
  place: Place | null;
  located: PinLocated;
  participants: readonly Participant[];
  canEdit: boolean;
  findAddress: (latlng: LatLng) => Promise<Address>;
  onRename: (name: string) => void;
  onMemo: (memo: string) => void;
  onCategory: (category: Category) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const creator = participants.find((p) => p.id === pin.createdBy);
  const position = pin.kind === "dropped" ? pin.position : null;

  return (
    <section className="card pin-card" aria-labelledby={`${id}-title`}>
      <div className="row spread">
        <h2 id={`${id}-title`} className="section-title">
          {label}
        </h2>
        <button type="button" className="btn small" onClick={onClose}>
          닫기
        </button>
      </div>

      <TextField
        key={`name:${pin.id}`}
        label="이름"
        value={pin.name ?? ""}
        placeholder={
          pin.kind === "kakao"
            ? (place?.name ?? pin.kakao.query)
            : "이름을 적어 주세요"
        }
        disabled={!canEdit}
        onCommit={onRename}
      />

      <fieldset className="field" disabled={!canEdit}>
        <legend className="field-label">카테고리</legend>
        <div className="category-picks">
          {CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              className="category-pick"
              aria-pressed={pin.category === category}
              onClick={() => onCategory(category)}
            >
              <CategoryIcon category={category} />
              {CATEGORY_LABELS[category]}
            </button>
          ))}
        </div>
      </fieldset>

      <TextField
        key={`memo:${pin.id}`}
        label="한 줄 메모"
        value={pin.memo ?? ""}
        placeholder="예: 저녁 7시 전에 가기"
        disabled={!canEdit}
        onCommit={onMemo}
      />

      <dl className="pin-facts">
        {pin.kind === "kakao" ? (
          <KakaoFacts
            placeId={pin.kakao.placeId}
            place={place}
            located={located}
          />
        ) : (
          <DroppedFacts position={position} findAddress={findAddress} />
        )}
        {creator && (
          <>
            <dt>넣은 사람</dt>
            <dd>{creator.nickname}</dd>
          </>
        )}
      </dl>

      {canEdit && pin.kind === "dropped" && position && (
        <p className="faint">핀을 끌어서 옮길 수 있어요.</p>
      )}
      {canEdit && (
        <button type="button" className="btn danger" onClick={onDelete}>
          장소 지우기
        </button>
      )}
    </section>
  );
}

/**
 * 입력칸. Enter를 누르거나 칸을 벗어나면 한 번만 문서에 쓴다(사용자 동작 하나가 트랜잭션 하나).
 * 고치는 동안에는 내 초안을 보여 준다. 그사이 남이 같은 칸을 바꿔도 초안과 포커스가 남는다.
 * 고치지 않을 때는 문서 값을 보여 준다.
 */
function TextField({
  label,
  value,
  placeholder,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  onCommit: (value: string) => void;
}) {
  const id = useId();
  // null이면 고치는 중이 아니다.
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== value) {
      onCommit(draft.trim());
    }
    setDraft(null);
  };
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        id={id}
        className="input"
        value={draft ?? value}
        placeholder={placeholder}
        maxLength={PIN_TEXT_MAX}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
      />
    </div>
  );
}

function KakaoFacts({
  placeId,
  place,
  located,
}: {
  placeId: string;
  place: Place | null;
  located: PinLocated;
}) {
  const link =
    place?.placeUrl ??
    `https://place.map.kakao.com/${encodeURIComponent(placeId)}`;
  return (
    <>
      <dt>주소</dt>
      <dd>
        {place
          ? (place.roadAddress ?? place.address ?? "주소가 없어요")
          : located === "loading"
            ? "찾는 중이에요"
            : "위치를 찾지 못함"}
      </dd>
      {place?.phone && (
        <>
          <dt>전화</dt>
          <dd>{place.phone}</dd>
        </>
      )}
      <dt>카카오맵</dt>
      <dd>
        <a href={link} target="_blank" rel="noreferrer noopener">
          카카오맵에서 보기
        </a>
      </dd>
    </>
  );
}

type AddressState =
  | { key: string; status: "loading" }
  | { key: string; status: "done"; text: string }
  | { key: string; status: "error" };

function DroppedFacts({
  position,
  findAddress,
}: {
  position: LatLng | null;
  findAddress: (latlng: LatLng) => Promise<Address>;
}) {
  const key = position ? `${position.lat},${position.lng}` : "";
  const [address, setAddress] = useState<AddressState | null>(null);

  useEffect(() => {
    if (!position) {
      return;
    }
    let active = true;
    // 찾은 주소는 이 화면에만 보여 준다. 문서에 쓰지 않는다(결정 0007).
    findAddress(position).then(
      (found) =>
        active &&
        setAddress({
          key,
          status: "done",
          text: found.roadAddress ?? found.address ?? "주소가 없는 곳이에요",
        }),
      () => active && setAddress({ key, status: "error" }),
    );
    return () => {
      active = false;
    };
    // position은 key로 본다. 같은 자리면 다시 찾지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, findAddress]);

  let text: string;
  if (!position) {
    text = "위치를 찾지 못함";
  } else if (address?.key !== key || address.status === "loading") {
    text = "찾는 중이에요";
  } else if (address.status === "error") {
    text = "주소를 찾지 못했어요";
  } else {
    text = address.text;
  }
  return (
    <>
      <dt>주소</dt>
      <dd>{text}</dd>
    </>
  );
}
