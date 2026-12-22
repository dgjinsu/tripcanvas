import { useMemo, type CSSProperties } from "react";
import { drawWorldRecap } from "../map/loadWorldRecapMap";
import { DOMESTIC } from "../trip/countries";
import { dayColor } from "../trip/dayColors";
import { formatDateRange } from "../trip/days";
import {
  recapDayHeading,
  recapMapLines,
  recapPlaceLink,
  type RecapDocument,
} from "./recap";
import { RecapMap, type DrawRecapMap } from "./RecapMap";
import "./recap.css";

/**
 * 여행 기록 한 장(결정 0082). 링크로 여는 페이지와 만든 사람의 미리 보기가 같이 쓴다.
 * 값은 모두 글로만 그린다. 링크는 카카오맵 주소를 이 화면이 다시 만든다.
 */
export function RecapView({
  recap,
  photoSrc,
  embedded = false,
  drawMap,
}: {
  recap: RecapDocument;
  /** 사진 id → 그릴 주소. 아직 없으면 null이다 */
  photoSrc: (photoId: string) => string | null;
  /** 다이얼로그 안의 미리 보기면 true다. 제목 단계를 하나 내린다 */
  embedded?: boolean;
  drawMap?: DrawRecapMap;
}) {
  const { lines, missing } = useMemo(
    () => recapMapLines(recap.days),
    [recap.days],
  );
  // 해외 여행은 MapLibre 지도와 구글 지도 링크를 쓴다(결정 0088).
  const overseas = (recap.country ?? DOMESTIC) !== DOMESTIC;
  const draw = drawMap ?? (overseas ? drawWorldRecap : undefined);
  const Title = embedded ? "h3" : "h1";
  const DayTitle = embedded ? "h4" : "h2";
  const period = [formatDateRange(recap.startDate, recap.endDate), recap.region]
    .filter(Boolean)
    .join(" · ");
  // 방문 시각은 여행지의 벽시계다(결정 0095). 해외 여행이면 보는 사람의 시각이 아니라고 적는다.
  const localTimes =
    overseas && recap.days.some((day) => day.stops.some((stop) => stop.visit));

  return (
    <article className="recap" data-embedded={embedded || undefined}>
      <header className="recap-head">
        <p className="recap-kicker">여행 기록</p>
        <Title className="recap-title">{recap.title}</Title>
        <p className="recap-period">{period}</p>
        {localTimes && (
          <p className="recap-zone">시각은 모두 여행지의 현지 시각이에요.</p>
        )}
        {recap.people && recap.people.length > 0 && (
          <p className="recap-people">
            함께 간 사람: {recap.people.join(", ")}
          </p>
        )}
      </header>

      <RecapMap
        lines={lines}
        caption={
          missing > 0 &&
          (overseas
            ? `지도에는 위치를 아는 곳만 보여요. 나머지 ${missing}곳은 이름을 눌러 카카오맵에서 봐요.`
            : `지도에는 직접 찍은 곳만 보여요. 나머지 ${missing}곳은 이름을 눌러 카카오맵에서 봐요.`)
        }
        {...(draw ? { draw } : {})}
      />

      {recap.days.map((day) => (
        <section
          key={day.number}
          className="recap-day"
          style={{ "--day": dayColor(day.number) } as CSSProperties}
          aria-label={recapDayHeading(recap.startDate, day.number)}
        >
          <DayTitle className="recap-day-title">
            {recapDayHeading(recap.startDate, day.number)}
          </DayTitle>
          {day.stops.length > 0 && (
            <ol className="recap-stops">
              {day.stops.map((stop, index) => {
                const link = recapPlaceLink(stop, overseas);
                const photos = stop.photoIds
                  .map((id) => ({ id, src: photoSrc(id) }))
                  .filter(
                    (photo): photo is { id: string; src: string } =>
                      photo.src !== null,
                  );
                return (
                  <li key={index} className="recap-stop">
                    <span className="recap-num" aria-hidden="true">
                      {index + 1}
                    </span>
                    <div className="recap-stop-body">
                      <p className="recap-stop-name">
                        {stop.visit && (
                          <span className="recap-time">{stop.visit}</span>
                        )}
                        {link ? (
                          <a
                            href={link}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {stop.name}
                          </a>
                        ) : (
                          <span>{stop.name}</span>
                        )}
                      </p>
                      {stop.memo && <p className="recap-memo">{stop.memo}</p>}
                      {photos.length > 0 && (
                        <div className="recap-photos">
                          {photos.map((photo, photoIndex) => (
                            <img
                              key={photo.id}
                              src={photo.src}
                              alt={`${stop.name} 사진 ${photoIndex + 1}`}
                              loading="lazy"
                              decoding="async"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          {day.night && (
            <p className="recap-night">
              묵은 곳:{" "}
              {recapPlaceLink(day.night, overseas) ? (
                <a
                  href={recapPlaceLink(day.night, overseas)!}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {day.night.name}
                </a>
              ) : (
                day.night.name
              )}
            </p>
          )}
        </section>
      ))}
    </article>
  );
}
