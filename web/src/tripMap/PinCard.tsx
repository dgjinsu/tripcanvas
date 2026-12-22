import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import type { Address, Participant, Place } from "../api/endpoints";
import {
  CATEGORIES,
  PIN_TEXT_MAX,
  type Category,
  type Pin,
} from "../collab/pins";
import type { LatLng } from "../geo/latLng";
import { CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { CategoryIcon } from "../map/CategoryIcon";
import { CATEGORY_LABELS } from "../map/pinIcons";
import { withSubject } from "../text/korean";
import { formatMoment, type TripDay } from "../trip/days";
import { DayPicks } from "./DayPicks";
import { isOpenSlot, type PinLocated } from "./pinViews";
import { LockIcon } from "./StateIcons";
import { PlanSection } from "./PlanSection";
import { VoteButton } from "./VoteButton";
import { VoterAvatars } from "./VoterAvatars";
import { urlHost } from "./pasteReview";
import { useOverseas } from "./overseasContext";
import { osmPlaceUrl } from "../places/worldPlaceSearch";
import { googleMapsLink } from "../trip/mapLinks";
import { hoursSummary } from "../trip/openingHours";
import { isWebUrl } from "../collab/pins";
import { usePlaceFacts } from "./placeHours";
import "./pinCard.css";

/**
 * 핀 카드(F-05, F-12). 이름, 카테고리, 메모를 고치고, 투표하고, 확정하고, 핀을 지운다.
 * 자주 하는 일을 위에 둔다. 머리 → 투표와 확정, 확정했으면 일정 세 칸(자리면 그 아래 후보) → 메모 → 댓글 → 장소 정보 → 지우기 차례다.
 * 지금 값만 보여 주고, 고르는 단추는 누를 때 연다(결정 0072).
 * 카카오 핀의 주소·전화는 화면이 다시 찾은 값이고, 직접 핀의 주소는 좌표로 찾은 값이다. 둘 다 저장하지 않는다(결정 0007).
 */
export function PinCard({
  pin,
  label,
  place,
  located,
  participants,
  meId,
  voters,
  day,
  days,
  canEdit,
  findAddress,
  onRename,
  onMemo,
  onCategory,
  onVote,
  voteEnded = false,
  voteEnd,
  voteHint,
  onConfirm,
  onSetDay,
  onUnconfirm,
  onStay,
  onArriveAt,
  focusTime,
  onDelete,
  onClose,
  lodging,
  onOpenPage,
  commentCount,
  comments,
  slotSection,
}: {
  pin: Pin;
  /** 지도와 목록에 보이는 이름 */
  label: string;
  /** 카카오 핀이고 찾았으면 그 장소 */
  place: Place | null;
  located: PinLocated;
  participants: readonly Participant[];
  meId: string;
  /** 투표한 참여자 id. 먼저 투표한 사람부터 */
  voters: readonly string[];
  /** 확정 핀의 Day. Day가 없거나 후보면 null이다 */
  day: number | null;
  /** 여행 기간의 Day들 */
  days: readonly TripDay[];
  canEdit: boolean;
  findAddress: (latlng: LatLng) => Promise<Address>;
  onRename: (name: string) => void;
  onMemo: (memo: string) => void;
  onCategory: (category: Category) => void;
  onVote: (on: boolean) => void;
  /** 이 장소의 투표가 마감됐는지(결정 0097) */
  voteEnded?: boolean;
  /** 이 장소가 따르는 투표 마감. 남은 시간이나 마감된 것을 보여 준다 */
  voteEnd?: ReactNode;
  /** 투표 단추에 붙일 단축키 툴팁 */
  voteHint?: string | undefined;
  /** day가 null이면 나중에 정하기다 */
  onConfirm: (day: number | null) => void;
  onSetDay: (day: number | null) => void;
  onUnconfirm: () => void;
  /** 머무는 시간(분). null이면 지운다 */
  onStay: (minutes: number | null) => void;
  /** 방문 시각(자정부터 센 분). null이면 지운다 */
  onArriveAt: (at: number | null) => void;
  /** 방문 시각 칸에 초점을 줄 때마다 다른 수. 없으면 주지 않는다 */
  focusTime?: number | undefined;
  onDelete: () => void;
  onClose: () => void;
  /** 숙소 핀일 때 확정 자리에 둘 내용(F-13). 숙소 확정은 숙소 비교에서 한다 */
  lodging?: ReactNode;
  /** 핀 페이지를 연다(F-06). 페이지를 열 수 없는 핀이면 주지 않는다 */
  onOpenPage?: () => void;
  /** 이 핀의 댓글 수. 지우기 전에 묻는다(결정 0059) */
  commentCount: number;
  /** 댓글 칸 */
  comments: ReactNode;
  /** 자리면 후보 칸, 장소면 어느 자리의 후보인지 고르는 칸(결정 0062) */
  slotSection?: ReactNode;
}) {
  const id = useId();
  const creator = participants.find((p) => p.id === pin.createdBy);
  const position = pin.kind === "dropped" ? pin.position : null;
  const [askDelete, setAskDelete] = useState(false);
  // 이름, 카테고리처럼 자주 고치지 않는 칸은 눌러야 열린다.
  const [editing, setEditing] = useState(false);
  const [deleteBox, handoffDelete] = useFocusHandoff<HTMLDivElement>();
  // 표가 있는 후보와 댓글이 있는 핀은 한 번 더 묻는다.
  // 묻는 동안 남이 표와 댓글을 모두 지우거나 확정하면 묻지 않은 상태로 돌아간다. 조건은 렌더할 때마다 다시 본다.
  const needsAsk =
    (voters.length > 0 && pin.confirmed === undefined) || commentCount > 0;
  const openSlot = isOpenSlot(pin);
  // 묻지 않은 상태로 돌려놓는다. 두면 남이 다시 투표하거나 댓글을 쓸 때 누르지 않은 확인 칸이 뜬다.
  if (askDelete && !needsAsk) {
    setAskDelete(false);
  }
  const voterNames = voters.map(
    (voterId) =>
      participants.find((p) => p.id === voterId)?.nickname ?? "알 수 없는 사람",
  );

  // 새로 찍어 이름이 없거나 카테고리를 고르지 않은 핀은 그 칸부터 보여 준다.
  // 카드를 여는 때 한 번만 정한다. 적자마자 칸이 아래로 내려가면 초점을 잃는다.
  const [nameFirst] = useState(
    () => canEdit && !pin.slot && pin.kind === "dropped" && !pin.name,
  );
  const [categoryFirst] = useState(
    () => canEdit && !pin.slot && pin.category === "other",
  );
  // 보기만 하는 사람에게는 꺼진 칸을 두지 않는다. 이름과 카테고리는 머리에 있다.
  const nameField = canEdit && (
    <TextField
      key={`name:${pin.id}`}
      label={pin.slot ? "자리 이름" : "이름"}
      value={(pin.slot ? pin.slot.title : pin.name) ?? ""}
      placeholder={
        pin.slot
          ? "예: 점심 밥집"
          : pin.kind === "kakao"
            ? (place?.name ?? pin.kakao.query)
            : "이름을 적어 주세요"
      }
      onCommit={onRename}
    />
  );
  // 정한 자리의 카테고리는 그 장소의 것이다. 숙소는 밤마다 정하므로 자리로 둘 수 없다
  const categoryField = canEdit && (!pin.slot || openSlot) && (
    <fieldset className="field">
      <legend className="field-label">카테고리</legend>
      <div className="category-picks">
        {CATEGORIES.filter((c) => !pin.slot || c !== "lodging").map(
          (category) => (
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
          ),
        )}
      </div>
    </fieldset>
  );

  // 날짜, 방문 시각, 머무는 시간. 확정한 장소와 자리에만 있다.
  const plan = (children?: ReactNode) => (
    <PlanSection
      day={day}
      days={days}
      arriveAt={pin.arriveAt ?? null}
      stay={pin.stayMinutes ?? null}
      canEdit={canEdit}
      focusTime={focusTime}
      onSetDay={onSetDay}
      onArriveAt={onArriveAt}
      onStay={onStay}
    >
      {children}
    </PlanSection>
  );
  // 이미 확정한 장소를 다른 자리의 후보로 넣는 일은 드물다. 고치는 자리에 함께 둔다.
  const slotLast =
    pin.confirmed !== undefined && !pin.slot && pin.takenBy === undefined;
  const moreFields = [
    !nameFirst && nameField,
    !categoryFirst && categoryField,
    slotLast && slotSection,
  ].filter(Boolean);

  return (
    <section className="card pin-card" aria-labelledby={`${id}-title`}>
      <div className="pin-card-head">
        <div className="pin-card-titles">
          <h2 id={`${id}-title`} className="section-title">
            {label}
          </h2>
          <span className="faint">{headText(pin, day)}</span>
        </div>
        {onOpenPage && (
          <button
            type="button"
            className="btn small pin-card-page"
            onClick={onOpenPage}
          >
            페이지 열기
          </button>
        )}
        <CloseButton onClick={onClose} />
      </div>

      {nameFirst && nameField}
      {categoryFirst && categoryField}

      {pin.slot ? (
        <>
          <div className="pin-section" role="group" aria-label="일정">
            {plan()}
          </div>
          {slotSection}
        </>
      ) : (
        <>
          <VoteSection
            pin={pin}
            voters={voters}
            participants={participants}
            meId={meId}
            canEdit={canEdit}
            onVote={onVote}
            hint={voteHint}
            ended={voteEnded}
            end={voteEnd}
          />
          {pin.category === "lodging"
            ? lodging
            : !isTaken(pin) && (
                <ConfirmSection
                  pin={pin}
                  days={days}
                  participants={participants}
                  canEdit={canEdit}
                  plan={plan}
                  onConfirm={onConfirm}
                  onUnconfirm={onUnconfirm}
                />
              )}
          {!slotLast && slotSection}
        </>
      )}
      {!canEdit && pin.confirmed === undefined && !isTaken(pin) && (
        <p className="view-only-note">
          <LockIcon />
          보기 전용이라 투표와 확정은 할 수 없어요.
        </p>
      )}

      {canEdit ? (
        <TextField
          key={`memo:${pin.id}`}
          label="한 줄 메모"
          value={pin.memo ?? ""}
          placeholder="예: 저녁 7시 전에 가기"
          onCommit={onMemo}
        />
      ) : (
        pin.memo && (
          <div className="pin-section">
            <span className="field-label">한 줄 메모</span>
            <span>{pin.memo}</span>
          </div>
        )
      )}

      {comments}

      <div
        className="pin-section pin-card-info"
        role="group"
        aria-labelledby={`${id}-info`}
      >
        <div className="row spread">
          <h3 id={`${id}-info`} className="field-label">
            {pin.slot ? "자리 정보" : "장소 정보"}
          </h3>
          {moreFields.length > 0 && (
            <button
              type="button"
              className="pin-card-edit"
              aria-label={pin.slot ? "자리 정보 고치기" : "장소 정보 고치기"}
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}
            >
              {editing ? "접기" : "고치기"}
            </button>
          )}
        </div>
        {editing && moreFields.length > 0 && (
          <div className="plan-edit">
            {!nameFirst && nameField}
            {!categoryFirst && categoryField}
            {slotLast && slotSection}
          </div>
        )}
        {pin.imageUrl && (
          <img
            className="pin-photo"
            src={pin.imageUrl}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        )}
        <dl className="pin-facts">
          {openSlot ? null : pin.kind === "kakao" ? (
            <KakaoFacts
              placeId={pin.kakao.placeId}
              place={place}
              located={located}
            />
          ) : (
            <DroppedFacts
              position={position}
              osm={pin.kind === "dropped" ? pin.osm : undefined}
              day={day}
              findAddress={findAddress}
            />
          )}
          {pin.sourceUrl && (
            <>
              <dt>원본 링크</dt>
              <dd>
                <a
                  href={pin.sourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {urlHost(pin.sourceUrl) ?? "링크 열기"}
                </a>
              </dd>
            </>
          )}
          {creator && (
            <>
              <dt>넣은 사람</dt>
              <dd>{creator.nickname}</dd>
            </>
          )}
        </dl>
        {canEdit &&
          pin.kind === "dropped" &&
          !pin.slot &&
          !isTaken(pin) &&
          position && <p className="faint">핀을 끌어서 옮길 수 있어요.</p>}
      </div>

      {canEdit && (
        <div ref={deleteBox} className="contents">
          {askDelete ? (
            <div
              className="ask-box"
              role="alertdialog"
              aria-label={pin.slot ? "자리 지우기" : "장소 지우기"}
              tabIndex={-1}
              data-focus-next
            >
              <strong>
                {voters.length > 0 &&
                  `${withSubject(voterNames.join(", "))} 투표한 장소예요.`}
                {voters.length > 0 && commentCount > 0 && " "}
                {commentCount > 0 && `댓글이 ${commentCount}개 있어요.`}
              </strong>
              <span>
                지우면{" "}
                {voters.length === 0
                  ? "댓글도"
                  : commentCount === 0
                    ? "표도"
                    : "표와 댓글도"}{" "}
                함께 지워져요. 그래도 지울까요?
              </span>
              <div className="row">
                <button type="button" className="btn danger" onClick={onDelete}>
                  지우기
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    handoffDelete();
                    setAskDelete(false);
                  }}
                >
                  취소
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="pin-card-delete"
              data-focus-next
              onClick={() => {
                if (needsAsk) {
                  handoffDelete();
                  setAskDelete(true);
                } else {
                  onDelete();
                }
              }}
            >
              {pin.slot ? "자리 지우기" : "장소 지우기"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** 제목 아래 한 줄. "맛집 · Day 1", "카페 · 후보", "투표로 정할 자리 · Day 1" */
function headText(pin: Pin, day: number | null): string {
  const state =
    day !== null
      ? `Day ${day}`
      : pin.confirmed !== undefined
        ? "Day를 정하지 않았어요"
        : isTaken(pin)
          ? "자리에 정한 장소"
          : "후보";
  // 숙소는 밤마다 정한다. 정했는지는 아래 칸이 말한다.
  return [
    isOpenSlot(pin) ? "투표로 정할 자리" : CATEGORY_LABELS[pin.category],
    ...(pin.category === "lodging" ? [] : [state]),
  ].join(" · ");
}

/** 자리에 정한 장소인지. 따로 확정하기도 한 장소는 확정 장소로 다룬다(결정 0062) */
const isTaken = (pin: Pin) =>
  pin.takenBy !== undefined && pin.confirmed === undefined;

/** 투표(시안 W14-PinCard). 한 사람이 한 표이고 다시 누르면 취소한다 */
function VoteSection({
  pin,
  voters,
  participants,
  meId,
  canEdit,
  onVote,
  hint,
  ended,
  end,
}: {
  pin: Pin;
  voters: readonly string[];
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  onVote: (on: boolean) => void;
  hint: string | undefined;
  ended: boolean;
  end: ReactNode;
}) {
  // 확정한 뒤에는 투표하지 않는다. 남은 표가 있을 때만 보여 준다.
  if (pin.confirmed !== undefined && voters.length === 0) {
    return null;
  }
  const voted = voters.includes(meId);
  const names = voters
    .map(
      (voterId) =>
        participants.find((p) => p.id === voterId)?.nickname ??
        "알 수 없는 사람",
    )
    .join(", ");
  return (
    <div className="pin-section pin-card-vote">
      <div className="row spread">
        <div className="row pin-card-voters">
          <span className="field-label">투표 {voters.length}표</span>
          <VoterAvatars ids={voters} participants={participants} max={6} />
          {names && <span className="faint">{names}</span>}
        </div>
        {canEdit && pin.confirmed === undefined && !isTaken(pin) && (
          <VoteButton voted={voted} hint={hint} ended={ended} onVote={onVote} />
        )}
      </div>
      {pin.confirmed === undefined && !isTaken(pin) && end}
    </div>
  );
}

/**
 * 확정(시안 W23-Confirm). 확정할 때 Day를 고르고, `나중에 정하기`면 Day가 없는 확정이 된다(결정 0021).
 * 확정하면 일정 세 칸이 된다. 확정한 사람과 되돌리기는 날짜를 고치는 자리에 있다. 숙소 핀에는 두지 않는다.
 */
function ConfirmSection({
  pin,
  days,
  participants,
  canEdit,
  plan,
  onConfirm,
  onUnconfirm,
}: {
  pin: Pin;
  days: readonly TripDay[];
  participants: readonly Participant[];
  canEdit: boolean;
  /** 일정 세 칸. 날짜를 고치는 자리에 둘 것을 받는다 */
  plan: (children: ReactNode) => ReactNode;
  onConfirm: (day: number | null) => void;
  onUnconfirm: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const confirmed = pin.confirmed;

  if (!confirmed) {
    if (!canEdit) {
      return null;
    }
    return (
      <div ref={box} className="contents">
        {picking ? (
          <div
            className="pin-section"
            role="group"
            aria-label="확정할 Day"
            tabIndex={-1}
            data-focus-next
          >
            <span className="field-label">어느 Day에 갈까요?</span>
            <DayPicks
              days={days}
              current={undefined}
              onPick={(picked) => {
                handoff();
                setPicking(false);
                onConfirm(picked);
              }}
            />
            <button
              type="button"
              className="btn small pin-card-cancel"
              onClick={() => {
                handoff();
                setPicking(false);
              }}
            >
              취소
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="btn primary"
            data-focus-next
            onClick={() => {
              handoff();
              setPicking(true);
            }}
          >
            확정
          </button>
        )}
      </div>
    );
  }

  const by = participants.find((p) => p.id === confirmed.by);
  const who = by ? withSubject(by.nickname) : "누군가";
  return (
    <div ref={box} className="contents">
      <div
        className="pin-section"
        role="group"
        aria-label="일정"
        tabIndex={-1}
        data-focus-next
      >
        {plan(
          <div className="plan-confirmed">
            <span className="faint">
              {confirmed.at !== null
                ? `${who} ${formatMoment(confirmed.at)}에 확정했어요.`
                : `${who} 확정했어요.`}
            </span>
            {canEdit && (
              <button
                type="button"
                className="pin-card-undo"
                onClick={() => {
                  handoff();
                  onUnconfirm();
                }}
              >
                확정 되돌리기
              </button>
            )}
          </div>,
        )}
      </div>
    </div>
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
  onCommit,
}: {
  label: string;
  value: string;
  placeholder: string;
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
  osm,
  day,
  findAddress,
}: {
  position: LatLng | null;
  /** 해외 장소 검색으로 넣은 핀의 OpenStreetMap 장소 id(결정 0088) */
  osm: string | undefined;
  /** 확정 핀의 Day. 그날 영업시간을 먼저 적는다 */
  day: number | null;
  findAddress: (latlng: LatLng) => Promise<Address>;
}) {
  const overseas = useOverseas();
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
      {osm && <OsmFacts osm={osm} day={day} />}
      {/* 해외 여행은 카카오맵이 그리지 않는다. 구글 지도와 OpenStreetMap으로 연다(결정 0088) */}
      {overseas && position && (
        <>
          <dt>구글 지도</dt>
          <dd>
            <a
              href={googleMapsLink(position)}
              target="_blank"
              rel="noreferrer noopener"
            >
              구글 지도에서 보기
            </a>
          </dd>
        </>
      )}
      {osm && (
        <>
          <dt>OpenStreetMap</dt>
          <dd>
            <a
              href={osmPlaceUrl(osm)}
              target="_blank"
              rel="noreferrer noopener"
            >
              OpenStreetMap에서 보기
            </a>
          </dd>
        </>
      )}
    </>
  );
}

/**
 * OpenStreetMap에 적힌 영업시간, 전화, 웹사이트(결정 0105). 해외 여행 화면에서만 받는다.
 * 받은 값은 이 화면의 메모리에만 있다. 문서에 쓰지 않는다.
 */
function OsmFacts({ osm, day }: { osm: string; day: number | null }) {
  const facts = usePlaceFacts(osm);
  if (facts === null) {
    return null;
  }
  const { state, hours, source } = facts;
  if (state.status !== "ready") {
    return (
      <>
        <dt>영업시간</dt>
        <dd>
          {state.status === "loading" ? (
            "불러오는 중이에요"
          ) : (
            <>
              불러오지 못했어요.{" "}
              <button
                type="button"
                className="btn link"
                onClick={() => source.store.retry(osm)}
              >
                다시 불러오기
              </button>
            </>
          )}
        </dd>
      </>
    );
  }
  const { openingHours, phone, website } = state.details;
  const phones = (phone ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  let hoursText: ReactNode;
  if (openingHours === null) {
    hoursText = "OpenStreetMap에 적혀 있지 않아요";
  } else if (hours === null) {
    hoursText = facts.parserFailed ? openingHours : "읽는 중이에요";
  } else {
    const summary = hoursSummary(hours, source.days, day);
    hoursText = (
      <>
        {summary.main}
        {summary.raw && (
          <span className="faint pin-hours-note">
            적힌 그대로예요. 방문 시각과 견주지 않아요.
          </span>
        )}
        {!summary.raw && (
          <details className="pin-hours">
            <summary>
              {summary.days.length > 0 ? "날짜마다 보기" : "적힌 글 보기"}
            </summary>
            {summary.days.length > 0 && (
              <ul>
                {summary.days.map((row) => (
                  <li key={row.label}>
                    <span className="faint">{row.label}</span> {row.text}
                  </li>
                ))}
              </ul>
            )}
            <p className="faint">
              적힌 글: <code>{openingHours}</code>
            </p>
          </details>
        )}
      </>
    );
  }
  return (
    <>
      <dt>영업시간</dt>
      <dd>{hoursText}</dd>
      {phones.length > 0 && (
        <>
          <dt>전화</dt>
          <dd>
            {phones.map((number, index) => (
              <Fragment key={number}>
                {index > 0 && ", "}
                <a href={`tel:${number.replace(/[^\d+]/g, "")}`}>{number}</a>
              </Fragment>
            ))}
          </dd>
        </>
      )}
      {website !== null && isWebUrl(website) && (
        <>
          <dt>웹사이트</dt>
          <dd>
            <a href={website} target="_blank" rel="noreferrer noopener">
              {urlHost(website) ?? "웹사이트 열기"}
            </a>
          </dd>
        </>
      )}
      <dt>출처</dt>
      <dd className="faint">
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer noopener"
        >
          © OpenStreetMap 기여자
        </a>
        . 실제와 다를 수 있어요.
      </dd>
    </>
  );
}
