import { createPortal } from "react-dom";
import type { ExportPlace, Itinerary } from "./itinerary";
import {
  AT_LEAST_NOTE,
  EMPTY_DAY_TEXT,
  NO_LODGING_TEXT,
  placeTitle,
  stopDetail,
} from "./itineraryText";

/** 이보다 긴 Day는 한 쪽에 다 들어가지 않을 수 있다. 통째로 넘기지 않고 장소 사이에서 나눈다 */
const KEEP_STOPS = 8;

/**
 * 종이에 찍는 일정(결정 0065). 화면에는 보이지 않는다. 인쇄할 때만 앱 대신 나온다(export.css).
 * 카카오 값이 없는 `Itinerary`만 받아 글로 복사와 같은 규칙을 지킨다.
 */
export function PrintSheet({ itinerary }: { itinerary: Itinerary }) {
  const { title, summary, days } = itinerary;
  return createPortal(
    <div className="print-sheet" aria-hidden="true">
      <h1>{title}</h1>
      <p className="print-summary">{summary}</p>
      {days.map(({ number, heading, leave, stops, night }) => (
        <section
          key={number}
          className={
            stops.length <= KEEP_STOPS ? "print-day keep" : "print-day"
          }
        >
          <h2>{heading}</h2>
          {leave !== null && <p>숙소에서 {leave}</p>}
          {stops.length === 0 && <p>{EMPTY_DAY_TEXT}</p>}
          {stops.map((stop, index) => (
            <div key={stop.id} className="print-stop">
              <span className="print-time">{stop.visit}</span>
              <span className="print-number">{index + 1}</span>
              <div>
                <strong>{placeTitle(stop)}</strong>
                <Details detail={stopDetail(stop)} place={stop} />
              </div>
            </div>
          ))}
          {night && (
            <div className="print-stop print-night">
              <span className="print-time">숙소</span>
              <span />
              <div>
                {night.place ? (
                  <>
                    <strong>{night.place.name}</strong>
                    <Details detail={night.arrive} place={night.place} />
                  </>
                ) : (
                  NO_LODGING_TEXT
                )}
              </div>
            </div>
          )}
        </section>
      ))}
      {days.some((day) => day.atLeast) && (
        <p className="print-note">{AT_LEAST_NOTE}</p>
      )}
    </div>,
    document.body,
  );
}

function Details({
  detail,
  place: { memo, link },
}: {
  detail: string | null;
  place: ExportPlace;
}) {
  return (
    <>
      {detail !== null && <span className="print-detail"> {detail}</span>}
      {memo !== null && <p>{memo}</p>}
      {link !== null && (
        <p className="print-link">
          <a href={link}>{decodeURI(link).replace("https://", "")}</a>
        </p>
      )}
    </>
  );
}
