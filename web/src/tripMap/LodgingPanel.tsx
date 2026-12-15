import { useEffect, useId, useRef, useState } from "react";
import type { NearestStation, Participant } from "../api/endpoints";
import type { Lodging } from "../collab/lodging";
import { PIN_TEXT_MAX } from "../collab/pins";
import { formatKm } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import { withSubject } from "../text/korean";
import { formatDate, formatDateRange, type TripDay } from "../trip/days";
import { formatWon, parseWon } from "../trip/price";
import {
  LODGING_SORTS,
  lodgingPick,
  sortLodgingRows,
  type LodgingRow,
  type LodgingSort,
} from "./lodgingViews";
import { urlHost } from "./pasteReview";
import { VoterAvatars } from "./VoterAvatars";
import "./lodging.css";

const LOCATED_TEXT = {
  loading: "위치를 찾는 중이에요",
  missing: "위치를 찾지 못함",
  error: "위치를 찾지 못했어요",
} as const;

/** N박째 밤의 날짜 글. N박째는 Day N의 밤이다 */
function nightText(days: readonly TripDay[], night: number): string {
  const day = days.find((d) => d.number === night);
  return day ? `${night}박째 · ${formatDate(day.date)} 밤` : `${night}박째`;
}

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
  findStation,
  onOnlyLodging,
  onPaste,
  onSelect,
  onRetry,
  onVote,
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
  /** 렌더마다 같은 함수여야 한다. 바뀌면 가까운 역을 다시 찾는다 */
  findStation: (latlng: LatLng) => Promise<NearestStation>;
  onOnlyLodging: (on: boolean) => void;
  onPaste: () => void;
  onSelect: (pinId: string) => void;
  onRetry: (row: LodgingRow) => void;
  onVote: (pinId: string, on: boolean) => void;
  onPrice: (pinId: string, price: number | null) => void;
  onMemo: (pinId: string, memo: string) => void;
  onConfirm: (pinId: string, nights: number[]) => void;
  onUnconfirm: (pinId: string, nights: number[]) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [sort, setSort] = useState<LodgingSort>("votes");
  const [confirming, setConfirming] = useState<string | null>(null);
  const stations = useNearestStations(rows, findStation);
  const sorted = sortLodgingRows(rows, sort);
  const pick = lodgingPick(rows);
  const nights = Array.from({ length: lodging.nightCount }, (_, i) => i + 1);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const name = (pinId: string) => byId.get(pinId)?.label ?? "지워진 숙소";
  const confirmingRow =
    confirming !== null ? (byId.get(confirming) ?? null) : null;

  return (
    <section className="card lodging-panel" aria-labelledby={`${id}-title`}>
      <div className="row spread">
        <div>
          <h2 id={`${id}-title`} className="lodging-title">
            숙소 후보 {rows.length}곳
          </h2>
          <p className="sub">
            {formatDateRange(startDate, endDate)} · {lodging.nightCount}박
          </p>
        </div>
        <button type="button" className="btn small" onClick={onClose}>
          닫기
        </button>
      </div>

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
            className="btn small"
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

      {pick?.kind === "leader" && canEdit && confirming === null && (
        <div className="lodging-pick">
          <div>
            <strong>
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
              onClick={() => setConfirming(pick.row.id)}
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
            {withSubject(pick.rows.map((row) => row.label).join(", "))} 똑같이{" "}
            {pick.rows[0]?.voters.length}표예요. 이야기해서 하나를 골라 주세요.
          </span>
        </div>
      )}

      {confirmingRow && canEdit && (
        <NightPicker
          key={confirmingRow.id}
          row={confirmingRow}
          nights={nights}
          days={days}
          lodging={lodging}
          name={name}
          onConfirm={(picked) => {
            setConfirming(null);
            onConfirm(confirmingRow.id, picked);
          }}
          onCancel={() => setConfirming(null)}
        />
      )}

      {rows.length === 0 ? (
        <p className="faint">
          아직 숙소 후보가 없어요. 숙소 링크를 붙여 넣거나 장소의 카테고리를
          숙소로 바꿔 보세요.
        </p>
      ) : (
        <table className="lodging-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: "31%" }}>
                숙소
              </th>
              <th scope="col" style={{ width: "13%" }}>
                1박
              </th>
              <th scope="col" style={{ width: "12%" }}>
                동선까지
              </th>
              <th scope="col" style={{ width: "15%" }}>
                가까운 역
              </th>
              <th scope="col" style={{ width: "14%" }}>
                투표
              </th>
              <th scope="col" style={{ width: "15%" }}>
                메모
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((row) => (
              <LodgingTableRow
                key={row.id}
                row={row}
                station={stations.get(row)}
                hasCenter={hasCenter}
                participants={participants}
                meId={meId}
                canEdit={canEdit}
                canConfirm={nights.length > 0}
                onSelect={onSelect}
                onRetry={onRetry}
                onRetryStation={() => stations.retry(row)}
                onVote={onVote}
                onPrice={onPrice}
                onMemo={onMemo}
                onConfirm={() => setConfirming(row.id)}
                onUnconfirm={onUnconfirm}
              />
            ))}
          </tbody>
        </table>
      )}
      <p className="sub">
        가격은 날짜마다 바뀌어서 직접 적어요. 칸을 누르면 바로 고칠 수 있어요.
        거리는 동선 중심(확정한 장소들의 가운데)까지 직선 거리예요.
      </p>
    </section>
  );
}

type StationLookup =
  | { status: "loading" }
  | { status: "done"; station: NearestStation }
  | { status: "error" };

/**
 * 숙소마다 가까운 역을 찾는다. 결과는 이 패널의 메모리에만 두고, 패널을 닫으면 버린다(결정 0023).
 * 숙소 위치가 바뀌면(남이 옮김) 새 위치로 다시 찾는다.
 */
function useNearestStations(
  rows: readonly LodgingRow[],
  findStation: (latlng: LatLng) => Promise<NearestStation>,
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
  participants,
  meId,
  canEdit,
  canConfirm,
  onSelect,
  onRetry,
  onRetryStation,
  onVote,
  onPrice,
  onMemo,
  onConfirm,
  onUnconfirm,
}: {
  row: LodgingRow;
  station: StationLookup | null;
  hasCenter: boolean;
  participants: readonly Participant[];
  meId: string;
  canEdit: boolean;
  canConfirm: boolean;
  onSelect: (pinId: string) => void;
  onRetry: (row: LodgingRow) => void;
  onRetryStation: () => void;
  onVote: (pinId: string, on: boolean) => void;
  onPrice: (pinId: string, price: number | null) => void;
  onMemo: (pinId: string, memo: string) => void;
  onConfirm: () => void;
  onUnconfirm: (pinId: string, nights: number[]) => void;
}) {
  const creator = participants.find((p) => p.id === row.createdBy);
  const voted = row.voters.includes(meId);
  const { state } = row;
  const rejected = state.status === "rejected";
  return (
    <tr className={rejected ? "lodging-rejected" : undefined}>
      <th scope="row">
        <div className="lodging-name">
          {row.imageUrl ? (
            <img
              className="lodging-photo"
              src={row.imageUrl}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="lodging-photo empty" aria-hidden="true">
              사진
            </span>
          )}
          <div className="lodging-name-text">
            <button
              type="button"
              className="link-button lodging-label"
              onClick={() => onSelect(row.id)}
            >
              {row.label}
            </button>
            <span className="sub">
              {[
                row.sourceUrl && (
                  <a
                    key="link"
                    href={row.sourceUrl}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {urlHost(row.sourceUrl) ?? "링크"}
                  </a>
                ),
                creator && (
                  <span key="by">{withSubject(creator.nickname)} 올림</span>
                ),
              ]
                .filter(Boolean)
                .flatMap((part, i) => (i > 0 ? [" · ", part] : [part]))}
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
                      onClick={() => onRetry(row)}
                    >
                      다시 찾기
                    </button>
                  </>
                )}
              </span>
            )}
            {canEdit && canConfirm && (
              <span className="row">
                <button
                  type="button"
                  className={
                    state.status === "confirmed"
                      ? "btn small"
                      : "btn small dark"
                  }
                  onClick={onConfirm}
                >
                  {state.status === "confirmed" ? "밤 더 고르기" : "확정"}
                </button>
                {state.status === "confirmed" && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => onUnconfirm(row.id, state.nights)}
                  >
                    확정 되돌리기
                  </button>
                )}
              </span>
            )}
          </div>
        </div>
      </th>
      <td>
        <PriceField
          label={`${row.label} 1박 가격`}
          price={row.price}
          disabled={!canEdit}
          onCommit={(price) => onPrice(row.id, price)}
        />
      </td>
      <td>
        {row.centerDistance !== null ? (
          <span>직선 {formatKm(row.centerDistance)}</span>
        ) : (
          <span className="faint">
            {hasCenter ? "위치를 몰라요" : "확정한 장소가 없어요"}
          </span>
        )}
      </td>
      <td>
        <StationCell station={station} onRetry={onRetryStation} />
      </td>
      <td>
        <div className="lodging-votes">
          <VoterAvatars ids={row.voters} participants={participants} max={3} />
          <strong>{row.voters.length}</strong>
          {canEdit && state.status !== "confirmed" && (
            <button
              type="button"
              className={voted ? "btn small vote voted" : "btn small vote"}
              aria-pressed={voted}
              aria-label={`${row.label}에 ${voted ? "투표함" : "투표"}`}
              onClick={() => onVote(row.id, !voted)}
            >
              {voted ? "투표함" : "투표"}
            </button>
          )}
        </div>
      </td>
      <td>
        <MemoField
          label={`${row.label} 한 줄 메모`}
          value={row.memo}
          disabled={!canEdit}
          onCommit={(memo) => onMemo(row.id, memo)}
        />
      </td>
    </tr>
  );
}

function StationCell({
  station,
  onRetry,
}: {
  station: StationLookup | null;
  onRetry: () => void;
}) {
  if (station === null) {
    return <span className="faint">위치를 몰라요</span>;
  }
  if (station.status === "loading") {
    return <span className="faint">찾는 중이에요</span>;
  }
  if (station.status === "error") {
    return (
      <span className="faint">
        찾지 못했어요{" "}
        <button type="button" className="link-button" onClick={onRetry}>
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
    <div>
      <div>{name}</div>
      {walkMinutes !== null && (
        <div className="sub">걸어서 {walkMinutes}분</div>
      )}
    </div>
  );
}

/**
 * 1박 가격 칸. Enter를 누르거나 칸을 벗어나면 한 번만 문서에 쓴다.
 * 고치는 동안에는 내 초안을 보여 준다. 남이 같은 칸을 바꿔도 초안이 남는다.
 */
function PriceField({
  label,
  price,
  disabled,
  onCommit,
}: {
  label: string;
  price: number | null;
  disabled: boolean;
  onCommit: (price: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const commit = () => {
    if (draft === null) {
      return;
    }
    const parsed = parseWon(draft);
    if (parsed === undefined) {
      setInvalid(true);
    } else if (parsed !== price) {
      onCommit(parsed);
    }
    setDraft(null);
  };
  return (
    <div className="lodging-field">
      <input
        className="input lodging-input"
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode="numeric"
        value={draft ?? (price !== null ? formatWon(price) : "")}
        placeholder={disabled ? "" : "적기"}
        maxLength={20}
        disabled={disabled}
        onFocus={() => setDraft(price !== null ? String(price) : "")}
        onChange={(e) => {
          setInvalid(false);
          setDraft(e.target.value);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
          } else if (e.key === "Escape") {
            setDraft(null);
          }
        }}
      />
      {invalid && <span className="lodging-error">숫자로 적어 주세요</span>}
    </div>
  );
}

/** 한 줄 메모 칸. 핀 카드의 메모와 같은 값이다 */
function MemoField({
  label,
  value,
  disabled,
  onCommit,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onCommit: (memo: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== value) {
      onCommit(draft.trim());
    }
    setDraft(null);
  };
  return (
    <input
      className="input lodging-input"
      aria-label={label}
      value={draft ?? value}
      placeholder={disabled ? "" : "메모"}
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
  );
}

/**
 * 숙소 확정의 밤 고르기(시안 W32). 밤마다 체크 칸을 두고 모든 밤을 기본으로 골라 둔다(결정 0021).
 * 이미 다른 숙소가 정해진 밤은 그 숙소에서 바뀐다고 알린다. 알림은 지금 문서를 보고 그린다.
 */
function NightPicker({
  row,
  nights,
  days,
  lodging,
  name,
  onConfirm,
  onCancel,
}: {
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
  return (
    <div className="lodging-confirm" role="group" aria-labelledby={`${id}-t`}>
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
                  지금은 {name(other)}예요. 이 숙소로 바뀌어요.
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
