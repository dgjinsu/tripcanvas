import { useEffect, useMemo, useState } from "react";
import type { Participant, RecapState } from "../api/endpoints";
import { errorMessage } from "../api/errorMessages";
import { Dialog } from "../components/Dialog";
import { Loading, Notice } from "../components/ui";
import { buildItinerary, type ItineraryInput } from "../export/itinerary";
import { formatMoment } from "../trip/days";
import { tripCountry } from "../trip/countries";
import { recapLink } from "../trip/links";
import type { RecapLinkApi, RecapPhotoSource } from "../tripMap/tripServices";
import {
  buildRecap,
  defaultPicks,
  photoPlaces,
  RECAP_MAX_PHOTOS,
  recapPhotoCount,
  visitedPinIds,
  type PagePhotos,
} from "./recap";
import type { DrawRecapMap } from "./RecapMap";
import { RecapView } from "./RecapView";

type Photos =
  { kind: "loading" } | { kind: "done"; found: PagePhotos; failed: number };
type Link =
  | { kind: "loading" }
  | { kind: "done"; state: RecapState }
  | { kind: "failed"; message: string };

const NO_PHOTOS: PagePhotos = new Map();

/** 고르는 동안 작게 보여 줄 사진. 받은 blob 주소는 다이얼로그를 닫으면 놓는다 */
function useThumbnails(
  source: RecapPhotoSource | null,
  photoIds: readonly string[],
): ReadonlyMap<string, string> {
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const key = photoIds.join(",");
  useEffect(() => {
    if (source === null || key === "") {
      return;
    }
    let active = true;
    const made: string[] = [];
    for (const id of key.split(",")) {
      source.load(id).then(
        (blob) => {
          const url = URL.createObjectURL(blob);
          made.push(url);
          if (active) {
            setUrls((before) => new Map(before).set(id, url));
          } else {
            URL.revokeObjectURL(url);
          }
        },
        // 받지 못한 사진은 고르는 칸에 이름만 남는다
        () => undefined,
      );
    }
    return () => {
      active = false;
      made.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [source, key]);
  return urls;
}

/**
 * 여행 기록 만들기(결정 0082). 일정과 고른 사진을 한 장으로 보여 주고, 만든 사람은 로그인 없이 보는 링크를 켜고 끈다.
 * 기록의 내용은 내보내기와 같은 `buildItinerary`로 만든다. 카카오에서 받은 값은 들어가지 않는다(결정 0007).
 * 누구나 미리 볼 수 있다. 링크는 만든 사람만 만든다.
 */
export function RecapDialog({
  ready,
  onClose,
  participants,
  owner,
  photosSource,
  linkApi,
  drawMap,
  origin = window.location.origin,
  ...input
}: ItineraryInput & {
  /** 문서를 다 읽었는지. 그 전에는 빈 기록을 올리지 않는다 */
  ready: boolean;
  onClose: () => void;
  participants: readonly Participant[];
  /** 만든 사람이면 true다. 링크를 켜고 끈다 */
  owner: boolean;
  /** 핀 페이지의 사진. null이면 사진 없이 미리 본다(견본 여행) */
  photosSource: RecapPhotoSource | null;
  /** 기록 링크. null이면 링크를 만들 수 없다(견본 여행) */
  linkApi: RecapLinkApi | null;
  drawMap?: DrawRecapMap;
  origin?: string;
}) {
  const { trip, pins, route, lodging, dayStarts } = input;
  const itinerary = useMemo(
    () => buildItinerary({ trip, pins, route, lodging, dayStarts }),
    [trip, pins, route, lodging, dayStarts],
  );
  const canLink = owner && linkApi !== null;

  // 사진은 문서를 다 읽은 뒤의 일정으로 한 번 찾는다. 찾는 동안 일정이 바뀌어도 다시 찾지 않는다.
  // 문서를 읽기 전의 일정은 비어 있을 수 있다. 그 일정으로 찾으면 올린 기록의 사진이 모두 빠진다.
  const [photos, setPhotos] = useState<Photos>(() =>
    photosSource === null
      ? { kind: "done", found: NO_PHOTOS, failed: 0 }
      : { kind: "loading" },
  );
  const [pagePinIds, setPagePinIds] = useState<readonly string[] | null>(null);
  if (ready && pagePinIds === null) {
    setPagePinIds(visitedPinIds(itinerary, pins));
  }
  /** `다시 찾기`를 누를 때마다 는다 */
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (photosSource === null || pagePinIds === null) {
      return;
    }
    // 다이얼로그를 닫으면 찾기를 멈추고 열어 둔 페이지 연결도 닫는다
    const abort = new AbortController();
    photosSource.find(pagePinIds, abort.signal).then(
      ({ found, failed }) =>
        !abort.signal.aborted &&
        setPhotos({ kind: "done", found, failed: failed.length }),
      () =>
        !abort.signal.aborted &&
        setPhotos({
          kind: "done",
          found: NO_PHOTOS,
          failed: pagePinIds.length,
        }),
    );
    return () => abort.abort();
  }, [photosSource, pagePinIds, attempt]);
  const findAgain = () => {
    setPhotos({ kind: "loading" });
    setPicked(null);
    setAttempt((n) => n + 1);
  };

  const [link, setLink] = useState<Link>(() =>
    canLink ? { kind: "loading" } : { kind: "failed", message: "" },
  );
  useEffect(() => {
    if (!canLink) {
      return;
    }
    let active = true;
    linkApi.state().then(
      (state) => active && setLink({ kind: "done", state }),
      (error: unknown) =>
        active && setLink({ kind: "failed", message: errorMessage(error) }),
    );
    return () => {
      active = false;
    };
  }, [canLink, linkApi]);

  const found = photos.kind === "done" ? photos.found : NO_PHOTOS;
  const places = useMemo(
    () => photoPlaces(itinerary, pins, found),
    [itinerary, pins, found],
  );
  const allPhotoIds = useMemo(
    () => places.flatMap((place) => place.photoIds),
    [places],
  );
  const thumbs = useThumbnails(photosSource, allPhotoIds);

  // 처음 고를 사진은 사진을 다 찾고 링크 상태를 받은 뒤에 한 번 정한다.
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const linkSettled = !canLink || link.kind !== "loading";
  if (picked === null && photos.kind === "done" && linkSettled) {
    const published = link.kind === "done" ? link.state.photoIds : [];
    setPicked(new Set(defaultPicks(places, published)));
  }
  const pickedSet = useMemo(() => picked ?? new Set<string>(), [picked]);

  const [withNames, setWithNames] = useState(false);
  const people = useMemo(
    () =>
      withNames
        ? participants.filter((p) => !p.removed).map((p) => p.nickname)
        : null,
    [withNames, participants],
  );
  const content = useMemo(
    () =>
      buildRecap({ itinerary, pins, photos: found, picked: pickedSet, people }),
    [itinerary, pins, found, pickedSet, people],
  );
  const country = tripCountry(trip);
  const preview = useMemo(
    () => ({
      ...content,
      title: itinerary.title,
      startDate: trip.startDate,
      endDate: trip.endDate,
      region: trip.region,
      country,
    }),
    [
      content,
      itinerary.title,
      trip.startDate,
      trip.endDate,
      trip.region,
      country,
    ],
  );

  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [copied, setCopied] = useState(false);

  const run = async (action: () => Promise<RecapState>) => {
    setBusy(true);
    setProblem(null);
    try {
      setLink({ kind: "done", state: await action() });
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
      setConfirmClose(false);
    }
  };
  const publish = () => run(() => linkApi!.publish(content));
  const turnOff = () =>
    run(async () => {
      await linkApi!.close();
      return { token: null, updatedAt: null, photoIds: [] };
    });

  const toggle = (id: string) => {
    const next = new Set(pickedSet);
    if (next.has(id)) {
      next.delete(id);
    } else if (next.size < RECAP_MAX_PHOTOS) {
      next.add(id);
    }
    setPicked(next);
  };

  const token = link.kind === "done" ? link.state.token : null;
  const url = token === null ? null : recapLink(origin, token);
  const empty = content.days.length === 0;
  const waiting = !ready || photos.kind === "loading" || picked === null;

  const copy = async () => {
    if (url === null) {
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Dialog
      title="여행 기록"
      sub="간 곳과 사진을 한 장으로 모아, 로그인 없이 보는 링크로 나눠요"
      onClose={onClose}
      className="recap-dialog"
    >
      <section className="dialog-section" aria-label="링크">
        {!canLink && (
          <Notice>
            {linkApi === null
              ? "견본 여행은 링크를 만들지 않아요. 기록이 어떻게 보이는지만 볼 수 있어요."
              : "링크는 여행을 만든 사람만 만들 수 있어요. 여기서는 미리 볼 수 있어요."}
          </Notice>
        )}
        {canLink && link.kind === "loading" && (
          <Loading label="링크를 확인하는 중이에요." />
        )}
        {canLink && link.kind === "failed" && (
          <Notice tone="danger">{link.message}</Notice>
        )}
        {canLink && link.kind === "done" && url === null && (
          <div className="export-head">
            <div className="export-text">
              <h3 className="section-title">링크가 꺼져 있어요</h3>
              <span className="sub small">
                링크를 만들면 아래 미리 보기 그대로 올라가요. 링크를 아는 사람은
                로그인 없이 볼 수 있어요.
              </span>
            </div>
            <button
              type="button"
              className="btn primary"
              disabled={busy || waiting || empty}
              onClick={() => void publish()}
            >
              링크 만들기
            </button>
          </div>
        )}
        {canLink && link.kind === "done" && url !== null && (
          <div className="recap-link">
            <div className="export-text">
              <h3 className="section-title">링크가 켜져 있어요</h3>
              {link.state.updatedAt && (
                <span className="sub small">
                  {formatMoment(Date.parse(link.state.updatedAt))}에 올렸어요.
                  그 뒤에 고친 일정과 사진은 다시 올려야 들어가요.
                </span>
              )}
            </div>
            <div className="recap-link-row">
              <input
                className="input"
                readOnly
                value={url}
                aria-label="기록 링크"
                onFocus={(event) => event.currentTarget.select()}
              />
              <button type="button" className="btn" onClick={() => void copy()}>
                {copied ? "복사했어요" : "복사"}
              </button>
            </div>
            <div className="recap-link-row">
              <a
                className="btn"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                열어 보기
              </a>
              <button
                type="button"
                className="btn primary"
                disabled={busy || waiting || empty}
                onClick={() => void publish()}
              >
                지금 내용으로 다시 올리기
              </button>
              {confirmClose ? (
                <span
                  className="recap-confirm"
                  role="group"
                  aria-label="링크 끄기 확인"
                >
                  <button
                    type="button"
                    className="btn danger"
                    disabled={busy}
                    onClick={() => void turnOff()}
                  >
                    끄기
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setConfirmClose(false)}
                  >
                    그대로 두기
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => setConfirmClose(true)}
                >
                  링크 끄기
                </button>
              )}
            </div>
            {confirmClose && (
              <span className="sub small">
                끄면 이 링크는 바로 막혀요. 다시 켜면 새 링크가 생겨요.
              </span>
            )}
          </div>
        )}
        {problem && <Notice tone="danger">{problem}</Notice>}
        <span className="visually-hidden" role="status">
          {copied ? "링크를 복사했어요." : ""}
        </span>
      </section>

      <section className="dialog-section" aria-label="넣을 것">
        <h3 className="section-title">넣을 것</h3>
        <p className="sub small">
          여행 제목, 기간, Day마다 간 곳과 방문 시각, 메모, 고른 사진이
          들어가요. 투표, 표, 가계부, 댓글은 넣지 않아요.
        </p>
        <label className="recap-check">
          <input
            type="checkbox"
            checked={withNames}
            onChange={(event) => setWithNames(event.target.checked)}
          />
          참여자 이름 넣기
        </label>
      </section>

      <section className="dialog-section" aria-label="사진 고르기">
        <h3 className="section-title">
          사진 고르기{" "}
          <span className="sub small">
            {recapPhotoCount(content)}/{RECAP_MAX_PHOTOS}장
          </span>
        </h3>
        {photosSource === null ? (
          <p className="sub small">견본 여행에는 사진이 없어요.</p>
        ) : photos.kind === "loading" ? (
          <Loading label="핀 페이지에서 사진을 찾는 중이에요." />
        ) : places.length === 0 && photos.failed === 0 ? (
          <p className="sub small">
            간 곳의 핀 페이지에 올린 사진이 없어요. 핀 페이지에 사진을 올리면
            여기서 고를 수 있어요.
          </p>
        ) : (
          <>
            {photos.failed > 0 && (
              <div className="recap-failed">
                <Notice tone="danger">
                  핀 페이지 {photos.failed}곳을 열지 못해 그곳 사진을 고를 수
                  없어요. 이대로 올리면 그 사진은 빠져요.
                </Notice>
                <button type="button" className="btn" onClick={findAgain}>
                  다시 찾기
                </button>
              </div>
            )}
            {places.map((place) => (
              <div key={place.pinId} className="recap-pick">
                <p className="recap-pick-name">{place.name}</p>
                <div className="recap-pick-photos">
                  {place.photoIds.map((id, index) => {
                    const on = pickedSet.has(id);
                    const full = !on && pickedSet.size >= RECAP_MAX_PHOTOS;
                    const src = thumbs.get(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className="recap-thumb"
                        aria-pressed={on}
                        disabled={full}
                        aria-label={`${place.name} 사진 ${index + 1}`}
                        onClick={() => toggle(id)}
                      >
                        {src ? <img src={src} alt="" /> : <span>사진</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </>
        )}
      </section>

      <section className="dialog-section" aria-label="미리 보기">
        <h3 className="section-title">미리 보기</h3>
        {!ready ? (
          <Loading label="일정을 읽는 중이에요." />
        ) : empty ? (
          <p className="sub small">
            Day에 넣은 장소나 정한 숙소가 아직 없어요. 일정을 짜면 기록을 만들
            수 있어요.
          </p>
        ) : (
          <div className="recap-preview">
            <RecapView
              recap={preview}
              photoSrc={(id) => thumbs.get(id) ?? null}
              embedded
              {...(drawMap ? { drawMap } : {})}
            />
          </div>
        )}
      </section>
    </Dialog>
  );
}
