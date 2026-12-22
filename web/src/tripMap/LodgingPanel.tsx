import { useEffect, useId, useRef, useState } from "react";
import type { NearestStation, Participant } from "../api/endpoints";
import type { Lodging } from "../collab/lodging";
import { PIN_TEXT_MAX } from "../collab/pins";
import { CloseButton } from "../components/ui";
import { formatKm } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import { hasFinalConsonant, withSubject } from "../text/korean";
import { formatDateRange, nightText, type TripDay } from "../trip/days";
import { formatWon, parseWon } from "../trip/price";
import { CommentCountText } from "./CommentCountText";
import {
  LODGING_RADII,
  LODGING_SORTS,
  lodgingPick,
  RADIUS_SHOWS,
  radiusMeters,
  sortLodgingRows,
  type LodgingRadius,
  type LodgingRow,
  type LodgingSort,
} from "./lodgingViews";
import { urlHost } from "./pasteReview";
import { VoteButton } from "./VoteButton";
import { VoterAvatars } from "./VoterAvatars";
import "./lodging.css";

const LOCATED_TEXT = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
} as const;

/**
 * 숙소 비교(F-13, 시안 W30~W33). 숙소 후보를 표로 나란히 보고, 투표하고, 밤을 골라 확정한다.
 * 확정은 `lodging`에만 쓴다. 가까운 역은 패널을 열 때 숙소마다 API로 찾고 이 패널의 메모리에만 둔다(결정 0023).
 */
export function LodgingPanel({
  rows,
  lodging,
  days,
  startDate,
  endDate,
  participants,
  meId,
  canEdit,
  hasCenter,
  onlyLodging,
  radius,
  findStation,
  onOnlyLodging,
  onRadius,
  onFocusRow,
  onPaste,
  onSelect,
  onRetry,
  onVote,
  voteEnded,
  onPrice,
  onMemo,
  onConfirm,
  onUnconfirm,
  onClose,
}: {
  /** buildLodgingRows의 결과. 문서 순서다 */
  rows: readonly LodgingRow[];
  lodging: Lodging;
  days: readonly TripDay[];
  startDate: string;
  endDate: string;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  /** 확정한 장소가 있어 동선 중심을 셀 수 있는지 */
  hasCenter: boolean;
  onlyLodging: boolean;
  /** 지도의 숙소 반경 원. 화면 상태다(결정 0080) */
  radius: LodgingRadius;
  /**
   * 렌더마다 같은 함수여야 한다. 바뀌면 가까운 역을 다시 찾는다.
   * null이면 찾지 않고 역 칸에 해외라 찾지 않는다고 적는다. 카카오에만 있는 기능이다(결정 0088)
   */
  findStation: ((latlng: LatLng) => Promise<NearestStation>) | null;
  onOnlyLodging: (on: boolean) => void;
  onRadius: (next: LodgingRadius) => void;
  /** 마우스를 올리거나 초점이 들어간 숙소. 지도에서 그 숙소의 원을 진하게 그린다 */
  onFocusRow: (pinId: string | null) => void;
  onPaste: () => void;
  onSelect: (pinId: string) => void;
  onRetry: (row: LodgingRow) => void;
  onVote: (pinId: string, on: boolean) => void;
  /** 투표가 마감된 숙소인지(결정 0097). 숙소 후보는 후보 목록의 마감을 따른다 */
  voteEnded?: (pinId: string) => boolean;
  onPrice: (pinId: string, price: number | null) => void;
  onMemo: (pinId: string, memo: string) => void;
  onConfirm: (pinId: string, nights: number[]) => void;
  onUnconfirm: (pinId: string, nights: number[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [sort, setSort] = useState<LodgingSort>("votes");
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const panel = useRef<HTMLElement>(null);
  /** 밤 고르기를 닫은 뒤 초점을 돌려줄 버튼. 다시 그린 뒤에 찾는다 */
  const returnTo = useRef<string | null>(null);
  const stations = useNearestStations(rows, findStation);
  const sorted = sortLodgingRows(rows, sort);
  const pick = lodgingPick(rows);
  const nights = Array.from({ length: lodging.nightCount }, (_, i) => i + 1);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const name = (pinId: string) => byId.get(pinId)?.label ?? "지워진 숙소";
  const confirmingRow =
    confirming !== null ? (byId.get(confirming.pinId) ?? null) : null;
  if (confirming !== null && confirmingRow === null) {
    // 남이 그 숙소를 지웠다. 되돌려 돌아와도 다시 열지 않는다. 쓰던 칸에서 초점을 뺏지 않으려고다.
    setConfirming(null);
  }
  const radiusText = `걸어서 ${radius.minutes}분 안`;
  // 이미 정한 숙소가 있으면 그 숙소가 표가 더 많을 수 있다. 남은 후보끼리의 순위라고 적는다.
  const amongRest = lodging.nights.size > 0 ? "남은 후보 중에서는 " : "";

  const openNights = (pinId: string, opener: string) =>
    setConfirming((prev) => ({ pinId, opener, count: (prev?.count ?? 0) + 1 }));
  const closeNights = (focusKey: string) => {
    returnTo.current = focusKey;
    setConfirming(null);
  };
  useEffect(() => {
    if (confirming !== null || returnTo.current === null) {
      return;
    }
    const key = returnTo.current;
    returnTo.current = null;
    const buttons = panel.current?.querySelectorAll<HTMLElement>(
      "[data-nights-opener]",
    );
    [...(buttons ?? [])]
      .find((button) => button.dataset.nightsOpener === key)
      ?.focus();
  }, [confirming]);

  return (
    <section
      ref={panel}
      className="card lodging-panel"
      aria-labelledby={`${id}-title`}
    >
      <div className="row spread head-row panel-head">
        <div>
          <h2 id={`${id}-title`} className="lodging-title">
            숙소 후보 {rows.length}곳
          </h2>
          <p className="sub">
            {formatDateRange(startDate, endDate)} · {lodging.nightCount}박
          </p>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      {rows.length > 0 && (
        <div className="row spread lodging-tools">
          <div className="lodging-sorts" role="group" aria-label="정렬">
            {LODGING_SORTS.map((option) => (
              <button
                key={option.key}
                type="button"
                className="lodging-sort"
                aria-pressed={sort === option.key}
                onClick={() => setSort(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="row">
            <button
              type="button"
              className="btn small lodging-only"
              aria-pressed={onlyLodging}
              onClick={() => onOnlyLodging(!onlyLodging)}
            >
              지도에 숙소만 보기
            </button>
            {canEdit && (
              <button type="button" className="btn small" onClick={onPaste}>
                숙소 링크 붙여넣기
              </button>
            )}
          </div>
        </div>
      )}

      {rows.length > 0 && <RadiusTools radius={radius} onRadius={onRadius} />}

      {nights.length > 0 && (
        <ul className="lodging-nights" aria-label="밤마다 정한 숙소">
          {nights.map((night) => {
            const stay = lodging.nights.get(night);
            return (
              <li key={night}>
                <span className="faint">{nightText(days, night)}</span>
                {stay ? (
                  <strong>{name(stay.pinId)}</strong>
                ) : (
                  <span className="faint">아직 정하지 않았어요</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {pick?.kind === "leader" && canEdit && confirmingRow === null && (
        <div className="lodging-pick">
          <div>
            <strong>
              {amongRest}
              {withSubject(pick.row.label)} {pick.row.voters.length}표로
              1등이에요
            </strong>
            {nights.length > 0 && (
              <span className="sub">
                확정할 때 묵을 밤을 골라요. 고른 밤의 동선 끝과 다음 날 시작에
                들어가요.
              </span>
            )}
          </div>
          {nights.length > 0 && (
            <button
              type="button"
              className="btn primary"
              data-nights-opener={PICK_OPENER}
              onClick={() => openNights(pick.row.id, PICK_OPENER)}
            >
              이 숙소로 확정
            </button>
          )}
        </div>
      )}
      {pick?.kind === "tie" && (
        <div className="tie-card" role="status">
          <strong>동점이에요</strong>
          <span className="faint">
            {amongRest}
            {withSubject(
              pick.rows.map((row) => row.label).join(", "),
            )} 똑같이 {pick.rows[0]?.voters.length}표예요. 이야기해서 하나를
            골라 주세요.
          </span>
        </div>
      )}

      {confirming && confirmingRow && canEdit && (
        <NightPicker
          key={confirmingRow.id}
          openCount={confirming.count}
          row={confirmingRow}
          nights={nights}
          days={days}
          lodging={lodging}
          name={name}
          onConfirm={(picked) => {
            // 확정하면 1등 카드는 다른 숙소로 바뀔 수 있다. 확정한 숙소의 줄로 돌아간다.
            closeNights(confirmingRow.id);
            onConfirm(confirmingRow.id, picked);
          }}
          onCancel={() => closeNights(confirming.opener)}
        />
      )}

      {rows.length === 0 ? (
        <div className="lodging-empty">
          <strong>아직 숙소 후보가 없어요</strong>
          {canEdit && (
            <>
              <span className="sub">
                예약 사이트의 숙소 링크를 모으면 가격과 거리를 나란히 보고
                투표로 정해요.
              </span>
              <button type="button" className="btn primary" onClick={onPaste}>
                숙소 링크 붙여넣기
              </button>
              <span className="faint">
                넣어 둔 장소는 카테고리를 숙소로 바꾸면 여기에 나와요.
              </span>
            </>
          )}
        </div>
      ) : (
        // 좁으면 표를 카드로 펼친다(display: block). 그때도 낭독기가 표로 읽게 역할을 적는다.
        <table
          role="table"
          className="lodging-table"
          aria-labelledby={`${id}-title`}
        >
          <thead role="rowgroup">
            <tr role="row">
              {/* 너비는 lodging.css가 정한다 */}
              <th role="columnheader" scope="col">
                숙소
              </th>
              <th role="columnheader" scope="col">
                1박 가격
              </th>
              <th role="columnheader" scope="col">
                동선 중심까지
              </th>
              <th role="columnheader" scope="col">
                {radiusText}
              </th>
              <th role="columnheader" scope="col">
                가까운 역
              </th>
              <th role="columnheader" scope="col">
                투표·확정
              </th>
              <th role="columnheader" scope="col">
                메모
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {sorted.map((row) => (
              <LodgingTableRow
                key={row.id}
                row={row}
                station={stations.get(row)}
                hasCenter={hasCenter}
                radiusText={radiusText}
                onFocusRow={onFocusRow}
                participants={participants}
                meId={meId}
                canEdit={canEdit}
                canConfirm={nights.length > 0}
                onSelect={onSelect}
                onRetry={onRetry}
                onRetryStation={() => stations.retry(row)}
                onVote={onVote}
                ended={voteEnded?.(row.id) ?? false}
                onPrice={onPrice}
                onMemo={onMemo}
                onConfirm={() => openNights(row.id, row.id)}
                onUnconfirm={onUnconfirm}
              />
            ))}
          </tbody>
        </table>
      )}
      {rows.length > 0 && (
        <p className="faint">
          가격은 날짜마다 바뀌어서 직접 적어요.
          {canEdit && " 칸을 누르면 바로 고칠 수 있어요."} 거리는 동선
          중심(확정한 장소들의 가운데)까지 직선 거리예요. &ldquo;걸어서{" "}
          {radius.minutes}분&rdquo;은 직선{" "}
          {formatKm(radiusMeters(radius.minutes))}로 어림한 값이라 실제로 걷는
          시간과 다를 수 있어요.
        </p>
      )}
    </section>
  );
}

/**
 * 지도의 숙소 반경 원을 켜고 끄고, 걸음과 그릴 숙소를 고른다(결정 0080).
 * 직선 거리라 이동 시간 API는 부르지 않는다.
 */
function RadiusTools({
  radius,
  onRadius,
}: {
  radius: LodgingRadius;
  onRadius: (next: LodgingRadius) => void;
}) {
  return (
    <div className="lodging-radius">
      <button
        type="button"
        className="btn small lodging-radius-toggle"
        aria-pressed={radius.on}
        onClick={() => onRadius({ ...radius, on: !radius.on })}
      >
        지도에 반경 원
      </button>
      <div className="lodging-sorts" role="group" aria-label="반경">
        {LODGING_RADII.map((option) => (
          <button
            key={option.minutes}
            type="button"
            className="lodging-sort"
            aria-pressed={radius.minutes === option.minutes}
            onClick={() => onRadius({ ...radius, minutes: option.minutes })}
          >
            걸어서 {option.minutes}분
          </button>
        ))}
      </div>
      {radius.on && (
        <div
          className="lodging-sorts lodging-radius-show"
          role="group"
          aria-label="원을 그릴 숙소"
        >
          {RADIUS_SHOWS.map((option) => (
            <button
              key={option.key}
              type="button"
              className="lodging-sort"
              aria-pressed={radius.show === option.key}
              onClick={() => onRadius({ ...radius, show: option.key })}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** 득표 1위 카드의 확정 버튼. 줄의 확정 버튼은 핀 id를 쓴다 */
const PICK_OPENER = "pick";

/** 밤 고르기를 연 숙소 */
interface Confirming {
  pinId: string;
  /** 연 버튼의 `data-nights-opener`. 취소하면 초점을 여기로 돌려준다 */
  opener: string;
  /** 열 때마다 늘어난다. 열려 있는데 다시 눌러도 밤 고르기로 초점을 옮긴다 */
  count: number;
}

type StationLookup =
  /** 해외 여행이라 찾지 않는다 */
  | { status: "off" }
  | { status: "loading" }
  | { status: "done"; station: NearestStation }
  | { status: "error" };

/**
 * 숙소마다 가까운 역을 찾는다. 결과는 이 패널의 메모리에만 두고, 패널을 닫으면 버린다(결정 0023).
 * 숙소 위치가 바뀌면(남이 옮김) 새 위치로 다시 찾는다.
 */
function useNearestStations(
  rows: readonly LodgingRow[],
  findStation: ((latlng: LatLng) => Promise<NearestStation>) | null,
) {
  const [results, setResults] = useState<ReadonlyMap<string, StationLookup>>(
    () => new Map(),
  );
  const [attempt, setAttempt] = useState(0);
  const requested = useRef(new Set<string>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const keyOf = (row: LodgingRow) =>
    row.position ? `${row.id}@${row.position.lat},${row.position.lng}` : null;
  const wanted = rows.flatMap((row) => {
    const key = keyOf(row);
    return key && row.position ? [{ key, position: row.position }] : [];
  });
  const wantedKey = wanted.map((w) => w.key).join("|");

  useEffect(() => {
    if (findStation === null) {
      return;
    }
    for (const { key, position } of wanted) {
      if (requested.current.has(key)) {
        continue;
      }
      requested.current.add(key);
      findStation(position).then(
        (station) =>
          mounted.current &&
          setResults((prev) =>
            new Map(prev).set(key, { status: "done", station }),
          ),
        () => {
          // 실패한 위치는 다시 찾기로 다시 묻는다.
          requested.current.delete(key);
          if (mounted.current) {
            setResults((prev) => new Map(prev).set(key, { status: "error" }));
          }
        },
      );
    }
    // wanted는 wantedKey로 본다. 같은 숙소, 같은 위치면 다시 찾지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, findStation, attempt]);

  return {
    get(row: LodgingRow): StationLookup | null {
      if (findStation === null) {
        return { status: "off" };
      }
      const key = keyOf(row);
      return key === null ? null : (results.get(key) ?? { status: "loading" });
    },
    retry(row: LodgingRow) {
      const key = keyOf(row);
      if (key !== null) {
        setResults((prev) => {
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
        setAttempt((n) => n + 1);
      }
    },
  };
}

function LodgingTableRow({
  row,
  station,
  hasCenter,
  radiusText,
  onFocusRow,
  participants,
  meId,
  canEdit,
  canConfirm,
  onSelect,
  onRetry,
  onRetryStation,
  onVote,
  ended,
  onPrice,
  onMemo,
  onConfirm,
  onUnconfirm,
}: {
  row: LodgingRow;
  station: StationLookup | null;
  hasCenter: boolean;
  radiusText: string;
  onFocusRow: (pinId: string | null) => void;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  canConfirm: boolean;
  onSelect: (pinId: string) => void;
  onRetry: (row: LodgingRow) => void;
  onRetryStation: () => void;
  onVote: (pinId: string, on: boolean) => void;
  /** 투표가 마감됐는지 */
  ended: boolean;
  onPrice: (pinId: string, price: number | null) => void;
  onMemo: (pinId: string, memo: string) => void;
  onConfirm: () => void;
  onUnconfirm: (pinId: string, nights: number[]) => void;
}) {
  const creator = participants.find((p) => p.id === row.createdBy);
  const voted = row.voters.includes(meId);
  const host = urlHost(row.sourceUrl)?.replace(/^www\./, "") ?? "링크";
  const { state } = row;
  const rejected = state.status === "rejected";
  const confirmText = state.status === "confirmed" ? "밤 더 고르기" : "확정";
  return (
    <tr
      role="row"
      className={rejected ? "lodging-rejected" : undefined}
      // 마우스는 올린 동안, 손가락은 누른 숙소를 다른 숙소를 누를 때까지 고른다. 키보드는 초점이 든 줄이다.
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          onFocusRow(row.id);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          onFocusRow(null);
        }
      }}
      onPointerDown={(event) => {
        if (event.pointerType !== "mouse") {
          onFocusRow(row.id);
        }
      }}
      onFocus={() => onFocusRow(row.id)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          onFocusRow(null);
        }
      }}
    >
      <th role="rowheader" scope="row">
        <div className="lodging-name">
          <LodgingPhoto key={row.imageUrl} url={row.imageUrl} />
          <div className="lodging-name-text">
            <button
              type="button"
              className="link-button lodging-label"
              onClick={() => onSelect(row.id)}
            >
              {row.label}
            </button>
            <span className="sub lodging-source">
              {row.sourceUrl && (
                <a
                  href={row.sourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  title={host}
                >
                  {host}
                </a>
              )}
              {creator && <span>{withSubject(creator.nickname)} 올림</span>}
            </span>
            {state.status === "confirmed" && (
              <span className="chip lodging-chip ok">
                {state.nights.join("·")}박째 숙소
              </span>
            )}
            {rejected && <span className="chip lodging-chip out">탈락</span>}
            {row.located !== "ok" && (
              <span className="faint">
                {LOCATED_TEXT[row.located]}
                {row.located === "error" && (
                  <>
                    {" "}
                    <button
                      type="button"
                      className="link-button"
                      aria-label={`${row.label} 위치 다시 찾기`}
                      onClick={() => onRetry(row)}
                    >
                      다시 찾기
                    </button>
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      </th>
      <td role="cell">
        {canEdit ? (
          <PriceField
            label={`${row.label} 1박 가격`}
            price={row.price}
            onCommit={(price) => onPrice(row.id, price)}
          />
        ) : row.price !== null ? (
          <span>{formatWon(row.price)}</span>
        ) : (
          <span className="faint">적지 않았어요</span>
        )}
      </td>
      <td role="cell">
        {row.centerDistance !== null ? (
          <span>직선 {formatKm(row.centerDistance)}</span>
        ) : (
          <span className="faint">
            {hasCenter ? "위치를 몰라요" : "확정한 장소가 없어요"}
          </span>
        )}
      </td>
      <td role="cell" data-label={radiusText}>
        {row.nearbyCount !== null ? (
          <span>확정 {row.nearbyCount}곳</span>
        ) : (
          <span className="faint">
            {!hasCenter ? "확정한 장소가 없어요" : "위치를 몰라요"}
          </span>
        )}
      </td>
      <td role="cell">
        <StationCell
          label={row.label}
          station={station}
          onRetry={onRetryStation}
        />
      </td>
      <td role="cell">
        <div className="lodging-votes">
          <div className="lodging-vote">
            <strong>{row.voters.length}표</strong>
            {canEdit && state.status !== "confirmed" && (
              <VoteButton
                voted={voted}
                label={row.label}
                ended={ended}
                onVote={(on) => onVote(row.id, on)}
              />
            )}
          </div>
          <VoterAvatars ids={row.voters} participants={participants} max={3} />
          {row.comments.count > 0 && (
            <button
              type="button"
              className="link-button lodging-comments"
              onClick={() => onSelect(row.id)}
            >
              {/* 띄어쓰기를 span 밖에 둬야 낭독기가 이름과 개수를 붙여 읽지 않는다 */}
              <span className="visually-hidden">{row.label}</span>{" "}
              <CommentCountText comments={row.comments} />
            </button>
          )}
          {canEdit && canConfirm && (
            <span className="lodging-decide">
              <button
                type="button"
                className={
                  state.status === "candidate" ? "btn small dark" : "btn small"
                }
                data-nights-opener={row.id}
                aria-label={`${row.label} ${confirmText}`}
                onClick={onConfirm}
              >
                {confirmText}
              </button>
              {state.status === "confirmed" && (
                <button
                  type="button"
                  className="btn small"
                  aria-label={`${row.label} 확정 되돌리기`}
                  onClick={() => onUnconfirm(row.id, state.nights)}
                >
                  확정 되돌리기
                </button>
              )}
            </span>
          )}
        </div>
      </td>
      <td role="cell">
        {canEdit ? (
          <MemoField
            label={`${row.label} 한 줄 메모`}
            value={row.memo}
            onCommit={(memo) => onMemo(row.id, memo)}
          />
        ) : row.memo !== "" ? (
          <span className="lodging-memo-text">{row.memo}</span>
        ) : (
          <span className="faint">메모 없음</span>
        )}
      </td>
    </tr>
  );
}

/** 링크의 대표 사진. 사진이 없거나 받지 못하면 빈 사진 자리를 둔다 */
function LodgingPhoto({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  if (url === null || failed) {
    return (
      <span className="lodging-photo empty" aria-hidden="true">
        사진
      </span>
    );
  }
  return (
    <img
      className="lodging-photo"
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  );
}

function StationCell({
  label,
  station,
  onRetry,
}: {
  label: string;
  station: StationLookup | null;
  onRetry: () => void;
}) {
  if (station === null) {
    return <span className="faint">위치를 몰라요</span>;
  }
  if (station.status === "off") {
    return <span className="faint">해외 여행은 찾지 않아요</span>;
  }
  if (station.status === "loading") {
    return <span className="faint">찾는 중이에요</span>;
  }
  if (station.status === "error") {
    return (
      <span className="faint">
        찾지 못했어요{" "}
        <button
          type="button"
          className="link-button"
          aria-label={`${label} 가까운 역 다시 찾기`}
          onClick={onRetry}
        >
          다시
        </button>
      </span>
    );
  }
  const { name, walkMinutes } = station.station;
  if (name === null) {
    return <span className="faint">가까운 역 없음</span>;
  }
  return (
    <div className="lodging-station">
      <div>{name}</div>
      {walkMinutes !== null && (
        <div className="sub">걸어서 {walkMinutes}분</div>
      )}
    </div>
  );
}

/**
 * 1박 가격 칸. Enter를 누르거나 칸을 벗어나면 한 번만 문서에 쓴다.
 * 글을 고치기 시작해야 초안이 생긴다. 들어갔다 나오기만 하면 쓰지 않는다. 그사이 남이 적은 가격을 덮지 않으려고다.
 * 고치는 동안에는 내 초안을 보여 준다. 남이 같은 칸을 바꿔도 초안이 남는다.
 */
function PriceField({
  label,
  price,
  onCommit,
}: {
  label: string;
  price: number | null;
  onCommit: (price: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  /** 읽지 못한 글을 적었을 때의 가격. 그 뒤 남이 가격을 바꾸면 알림을 거둔다 */
  const [rejectedAt, setRejectedAt] = useState<{ price: number | null } | null>(
    null,
  );
  const invalid = rejectedAt !== null && rejectedAt.price === price;
  const errorId = useId();
  /** 한글을 조합하는 중에 Enter를 눌렀다. 조합이 끝난 글로 쓴다 */
  const enterWhileComposing = useRef(false);
  const commit = (text: string | null) => {
    if (text === null) {
      return;
    }
    const parsed = parseWon(text);
    if (parsed === undefined) {
      setRejectedAt({ price });
    } else if (parsed !== price) {
      onCommit(parsed);
    }
    setDraft(null);
  };
  return (
    <div className="lodging-field">
      <input
        className="input lodging-input lodging-price"
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? errorId : undefined}
        inputMode="numeric"
        value={draft ?? (price !== null ? formatWon(price) : "")}
        placeholder="적기"
        maxLength={20}
        onChange={(e) => {
          setRejectedAt(null);
          setDraft(e.target.value);
        }}
        onBlur={() => commit(draft)}
        onCompositionEnd={(e) => {
          if (enterWhileComposing.current) {
            enterWhileComposing.current = false;
            commit(e.currentTarget.value);
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) {
            enterWhileComposing.current = e.code === "Enter";
          } else if (e.key === "Enter") {
            commit(draft);
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
      />
      {invalid && (
        <span id={errorId} className="lodging-error" role="alert">
          숫자로 적어 주세요
        </span>
      )}
    </div>
  );
}

/**
 * 한 줄 메모 칸. 핀 카드의 메모와 같은 값이다. 문서에 쓰는 때는 가격 칸과 같다.
 * 긴 메모도 다 보이게 화면에서만 줄을 바꾼다. 값에는 줄바꿈을 넣지 않는다.
 */
function MemoField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (memo: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string | null) => {
    if (text !== null && text.trim() !== value) {
      onCommit(text.trim());
    }
    setDraft(null);
  };
  const shown = draft ?? value;
  return (
    // 같은 글을 뒤에 그려 높이를 잰다(lodging.css의 .lodging-memo)
    <div className="lodging-memo" data-text={shown}>
      <textarea
        className="input lodging-input"
        aria-label={label}
        rows={1}
        value={shown}
        placeholder="메모"
        maxLength={PIN_TEXT_MAX}
        onChange={(e) => {
          // 한글을 조합하는 중에 누른 Enter는 keydown이 아니라 줄바꿈 입력으로 온다.
          const { inputType } = e.nativeEvent as InputEvent;
          if (inputType === "insertLineBreak") {
            commit(
              draft === null ? null : e.target.value.replace(/[\r\n]+/g, ""),
            );
          } else {
            setDraft(e.target.value.replace(/\s*[\r\n]+\s*/g, " "));
          }
        }}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            commit(draft);
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
      />
    </div>
  );
}

/**
 * 숙소 확정의 밤 고르기(시안 W32). 밤마다 체크 칸을 두고 모든 밤을 기본으로 골라 둔다(결정 0021).
 * 이미 다른 숙소가 정해진 밤은 그 숙소에서 바뀐다고 알린다. 알림은 지금 문서를 보고 그린다.
 * 표 위에 열린다. 아래쪽 줄에서 열어도 보이게 초점을 옮긴다. 초점이 옮겨 가면 브라우저가 그 자리로 민다.
 */
function NightPicker({
  openCount,
  row,
  nights,
  days,
  lodging,
  name,
  onConfirm,
  onCancel,
}: {
  openCount: number;
  row: LodgingRow;
  nights: readonly number[];
  days: readonly TripDay[];
  lodging: Lodging;
  name: (pinId: string) => string;
  onConfirm: (nights: number[]) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [picked, setPicked] = useState<ReadonlySet<number>>(
    () => new Set(nights),
  );
  const chosen = nights.filter((n) => picked.has(n));
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [openCount]);
  return (
    <div
      ref={box}
      className="lodging-confirm"
      role="group"
      aria-labelledby={`${id}-t`}
      tabIndex={-1}
      onKeyDown={(e) => {
        // 창의 Esc는 패널을 닫는다. 여기서는 밤 고르기만 닫는다.
        if (e.key === "Escape") {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <strong id={`${id}-t`}>{row.label}에서 묵을 밤을 골라요</strong>
      <ul className="lodging-night-picks">
        {nights.map((night) => {
          const stay = lodging.nights.get(night);
          const other = stay && stay.pinId !== row.id ? stay.pinId : null;
          return (
            <li key={night}>
              <label>
                <input
                  type="checkbox"
                  checked={picked.has(night)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.target.checked) {
                      next.add(night);
                    } else {
                      next.delete(night);
                    }
                    setPicked(next);
                  }}
                />
                {nightText(days, night)}
              </label>
              {other !== null && picked.has(night) && (
                <span className="lodging-warn">
                  지금은 {name(other)}
                  {hasFinalConsonant(name(other)) ? "이에요" : "예요"}. 이
                  숙소로 바뀌어요.
                </span>
              )}
              {stay?.pinId === row.id && (
                <span className="faint">이미 이 숙소예요.</span>
              )}
            </li>
          );
        })}
      </ul>
      {chosen.length > 0 && (
        <span className="sub">
          {chosen
            .map(
              (night) =>
                `Day ${night} 끝${night < days.length ? `과 Day ${night + 1} 시작` : ""}`,
            )
            .join(", ")}
          에 들어가요.
        </span>
      )}
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={chosen.length === 0}
          onClick={() => onConfirm(chosen)}
        >
          확정
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          취소
        </button>
      </div>
    </div>
  );
}
