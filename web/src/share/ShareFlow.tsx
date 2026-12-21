import { useEffect, useState, useSyncExternalStore } from "react";
import { errorMessage } from "../api/errorMessages";
import { previewCandidates } from "../api/endpoints";
import type { CandidateResult } from "../collab/candidates";
import { isWebUrl } from "../collab/pins";
import { Notice } from "../components/ui";
import { createApiPlaceSearch } from "../places/placeSearch";
import {
  apiWorldSearch,
  createCountrySearch,
  WORLD_SEARCH_ATTRIBUTION,
} from "../places/worldPlaceSearch";
import { DOMESTIC, tripCountry } from "../trip/countries";
import { rowTitle, type PasteRow } from "../tripMap/pasteReview";
import type { SharedContent } from "./sharedText";
import { ShareFooter } from "./ShareFooter";
import { SharePlace } from "./SharePlace";
import { createShareReview } from "./shareReview";
import {
  LeavingNotice,
  ShareClose,
  ShareFootWaiting,
  ShareTripSection,
} from "./ShareTripParts";
import { useShareTrip } from "./useShareTrip";
import "./share.css";

/** 공유받은 링크 하나를 여행에 넣는다. 누르기 전에는 문서에 쓰지 않는다 */
export function ShareFlow({ shared }: { shared: SharedContent }) {
  const choice = useShareTrip();
  const [session] = useState(() =>
    createShareReview(shared, {
      preview: ({ tripId, token }, text) =>
        previewCandidates(tripId, token, text),
      createSearch: (getToken, getCountry) =>
        createCountrySearch(
          createApiPlaceSearch(getToken),
          apiWorldSearch(getToken),
          getCountry,
        ),
    }),
  );
  const { review } = session;
  const state = useSyncExternalStore(review.subscribe, review.getState);
  const row = state.rows[0] ?? null;
  const [result, setResult] = useState<CandidateResult | null>(null);
  const [delivered, setDelivered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const added = result !== null;
  /** 문서에 썼지만 서버가 받은 것을 아직 보지 못했다 */
  const unsent = result?.status === "created" && !delivered;

  useEffect(() => {
    if (!unsent) {
      return;
    }
    // 보내는 중에 창을 닫으면 브라우저가 한 번 더 묻는다.
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [unsent]);

  const { option, token } = choice;
  const tripId = option?.trip.id ?? null;
  const region = option?.trip.region ?? "";
  const country = option ? tripCountry(option.trip) : DOMESTIC;

  useEffect(() => {
    if (tripId !== null && token !== null) {
      session.use({ tripId, token, region, country });
    }
  }, [session, tripId, token, region, country]);

  return (
    <div className="share-screen">
      <header className="share-head">
        <ShareClose blocked={unsent} onBlocked={() => setLeaving(true)} />
        <div>
          <h1>후보로 넣기</h1>
          <p className="faint">
            {shared.link !== null
              ? "공유받은 링크예요"
              : "공유받은 장소 이름이에요"}
          </p>
        </div>
      </header>

      <main className="share-body">
        {leaving && unsent && (
          <LeavingNotice
            message="아직 보내지 못했어요. 닫으면 후보가 사라질 수 있어요."
            onStay={() => setLeaving(false)}
          />
        )}
        <SharedCard
          shared={shared}
          row={row}
          loading={state.phase === "loading"}
        />

        <ShareTripSection
          choice={choice}
          locked={added}
          rejectedNote={
            unsent
              ? "방금 넣은 후보는 보내지 못했어요. 들어간 뒤 후보에 없으면 다시 공유해 주세요."
              : undefined
          }
        />

        {state.error !== null && token !== null && (
          <Notice tone="warn">
            <span>{errorMessage(state.error, "trip")}</span>
            <button type="button" className="btn small" onClick={session.retry}>
              다시 시도
            </button>
          </Notice>
        )}
        {state.phase === "review" && row === null && (
          <Notice tone="warn">읽을 수 있는 링크나 장소 이름이 없어요.</Notice>
        )}
        {row !== null && !added && (
          <SharePlace
            key={row.key}
            row={row}
            review={review}
            {...(country !== DOMESTIC
              ? { attribution: WORLD_SEARCH_ATTRIBUTION }
              : {})}
          />
        )}
      </main>

      {option !== null && token !== null ? (
        <ShareFooter
          key={`${option.trip.id}:${token}`}
          option={option}
          token={token}
          row={row}
          result={result}
          delivered={delivered}
          onAdded={setResult}
          onDelivered={() => setDelivered(true)}
          onRejected={() => choice.reject(option, token)}
        />
      ) : (
        <ShareFootWaiting choice={choice} label="후보로 넣기" />
      )}
    </div>
  );
}

/** 받은 링크의 사진과 제목. 주소는 누를 수 없게 글로만 그린다 */
function SharedCard({
  shared,
  row,
  loading,
}: {
  shared: SharedContent;
  row: PasteRow | null;
  loading: boolean;
}) {
  const image = isWebUrl(row?.candidate.imageUrl)
    ? row.candidate.imageUrl
    : null;
  const read = row?.candidate.status === "OK";
  return (
    <section className="share-card" aria-label="공유받은 내용">
      {image !== null && (
        <img src={image} alt="" referrerPolicy="no-referrer" />
      )}
      <div className="share-card-text">
        {loading ? (
          <span className="faint" role="status">
            링크를 읽는 중이에요.
          </span>
        ) : (
          read && <span className="faint">링크에서 읽었어요</span>
        )}
        <strong>
          {row !== null ? rowTitle(row) : (shared.name ?? "공유받은 링크")}
        </strong>
        {shared.link !== null && (
          <span className="faint share-link">{shared.link}</span>
        )}
      </div>
    </section>
  );
}
