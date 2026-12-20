import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { Link } from "react-router";
import type { Address } from "../api/endpoints";
import { Loading, Notice } from "../components/ui";
import type { LatLng } from "../geo/latLng";
import { readPhotoFile } from "../photos/photoExif";
import { createPhotoReview } from "../photos/photoReview";
import { createApiPlaceSearch } from "../places/placeSearch";
import { PhotoReviewStep } from "../tripMap/PhotoStep";
import { takeSharedPhotos } from "./sharedPhotos";
import { SharePhotosFooter, type PendingPhotos } from "./SharePhotosFooter";
import {
  LeavingNotice,
  ShareClose,
  ShareFootWaiting,
  ShareTripSection,
} from "./ShareTripParts";
import { useShareTrip } from "./useShareTrip";
import "./share.css";

type Load = "loading" | "missing" | "ok";

/** 여행을 고르기 전에는 주소를 찾지 않는다. 주소 찾기에도 여행의 토큰이 있어야 한다 */
const waitForTrip = () => new Promise<Address>(() => undefined);

/**
 * 휴대폰의 공유하기로 받은 사진에서 찍은 곳을 찾아 후보로 넣는다(결정 0083).
 * 사진은 이 기기에서 앞부분만 읽는다. 누르기 전에는 문서에 쓰지 않는다
 */
export function SharePhotosFlow({ id }: { id: string }) {
  const choice = useShareTrip();
  const [review] = useState(() => createPhotoReview({ read: readPhotoFile }));
  const state = useSyncExternalStore(review.subscribe, review.getState);
  const [load, setLoad] = useState<Load>("loading");
  const [pending, setPending] = useState<PendingPhotos | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const unsent = pending !== null;

  useEffect(() => {
    let live = true;
    void takeSharedPhotos(id).then((photos) => {
      if (!live) {
        return;
      }
      if (photos === null) {
        setLoad("missing");
        return;
      }
      setLoad("ok");
      void review.pick(photos.files, "other", photos.picked);
    });
    return () => {
      live = false;
    };
  }, [id, review]);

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
  const search = useMemo(
    () => (token === null ? null : createApiPlaceSearch(() => token)),
    [token],
  );
  // 렌더마다 같은 함수여야 한다. 줄마다 이 함수가 바뀔 때 주소를 다시 찾는다.
  const findAddress = useCallback(
    (latlng: LatLng) =>
      search === null ? waitForTrip() : search.addressAt(latlng),
    [search],
  );
  // 넣은 줄의 핀은 서버가 받은 뒤에만 줄에 적는다. 그때는 문서에 있다.
  const addedIds = useMemo(
    () =>
      new Set(
        state.rows.flatMap((row) =>
          row.result === null ? [] : [row.result.pinId],
        ),
      ),
    [state.rows],
  );

  const reading = load === "loading" || state.phase !== "review";
  const nothingFound = !reading && state.rows.length === 0;

  return (
    <div className="share-screen">
      <header className="share-head">
        <ShareClose blocked={unsent} onBlocked={() => setLeaving(true)} />
        <div>
          <h1>사진으로 후보 넣기</h1>
          <p className="faint">
            {load === "ok" && state.picked > 0
              ? `공유받은 사진 ${state.picked}장이에요`
              : "공유받은 사진이에요"}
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
        {load === "loading" && <Loading label="사진을 꺼내는 중이에요." />}
        {load === "missing" && (
          <Notice tone="warn">
            공유받은 사진을 찾지 못했어요. 이 화면을 다시 열었다면 사진을 다시
            공유해 주세요.
          </Notice>
        )}
        {load === "ok" && (
          <>
            <p className="sub">
              찍은 위치에 핀 후보를 넣어요. 사진은 올리지 않고 이 기기에서
              위치와 찍은 날만 읽어요.
            </p>
            <ShareTripSection
              choice={choice}
              locked={unsent || doneCount > 0}
              rejectedNote={
                unsent
                  ? "방금 넣은 후보는 보내지 못했어요. 들어간 뒤 후보에 없으면 다시 공유해 주세요."
                  : undefined
              }
            />
            {state.phase !== "idle" && (
              <fieldset className="plain share-photos" disabled={unsent}>
                <legend className="share-label">사진에서 찾은 곳</legend>
                <PhotoReviewStep
                  state={state}
                  review={review}
                  pinIds={addedIds}
                  summary={null}
                  findAddress={findAddress}
                />
              </fieldset>
            )}
          </>
        )}
      </main>

      {load === "missing" || nothingFound ? (
        <footer className="share-foot">
          <Link to="/" className="btn primary large" replace>
            내 여행으로 가기
          </Link>
        </footer>
      ) : option !== null && token !== null && !reading ? (
        <SharePhotosFooter
          key={`${option.trip.id}:${token}`}
          option={option}
          token={token}
          state={state}
          pending={pending}
          doneCount={doneCount}
          onAdded={setPending}
          onDelivered={() => {
            if (pending !== null) {
              review.markAdded(pending.keys, pending.results);
              setDoneCount((count) => count + pending.results.length);
              setPending(null);
            }
          }}
          onRejected={() => choice.reject(option, token)}
        />
      ) : (
        <ShareFootWaiting
          choice={choice}
          label="후보로 넣기"
          note={
            reading && choice.option !== null
              ? "사진을 읽는 중이에요."
              : undefined
          }
        />
      )}
    </div>
  );
}
