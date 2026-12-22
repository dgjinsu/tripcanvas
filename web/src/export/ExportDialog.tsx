import { useEffect, useMemo, useRef, useState } from "react";
import { Dialog } from "../components/Dialog";
import { Loading, Notice } from "../components/ui";
import { calendarEvents, calendarFile, calendarFileName } from "./calendarFile";
import { downloadText } from "./downloadText";
import { isOverseas } from "../trip/countries";
import { tripTimeZone } from "../trip/timeZones";
import { buildItinerary, type ItineraryInput } from "./itinerary";
import { itineraryText } from "./itineraryText";
import { PrintSheet } from "./PrintSheet";
import "./export.css";

/** "복사했어요"를 보여 주는 시간 */
const COPIED_MS = 2000;

/**
 * 일정 내보내기(결정 0065). 글로 복사, 인쇄, 캘린더 파일 세 가지다.
 * 모두 이 브라우저에서 만든다. 문서와 서버에는 아무것도 쓰지 않아서 보기 권한으로도 쓴다.
 */
export function ExportDialog({
  ready,
  onClose,
  trip,
  pins,
  route,
  lodging,
  dayStarts,
  legTimes,
}: ItineraryInput & {
  /** 문서를 다 읽었는지. 그 전에는 빈 일정을 내보내지 않는다 */
  ready: boolean;
  onClose: () => void;
}) {
  const itinerary = useMemo(
    () => buildItinerary({ trip, pins, route, lodging, dayStarts, legTimes }),
    [trip, pins, route, lodging, dayStarts, legTimes],
  );
  const text = useMemo(() => itineraryText(itinerary), [itinerary]);
  const events = useMemo(
    () => calendarEvents(itinerary, trip.id),
    [itinerary, trip.id],
  );
  const preview = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (copied !== "done") {
      return;
    }
    const timer = setTimeout(() => setCopied(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("done");
    } catch {
      // 카톡 안의 브라우저처럼 복사를 막는 곳이 있다. 손으로 복사하게 글을 골라 둔다.
      setCopied("failed");
      preview.current?.focus();
      preview.current?.select();
    }
  };

  const save = () => {
    downloadText(
      calendarFile(itinerary.title, events, Date.now(), tripTimeZone(trip)),
      calendarFileName(itinerary.title),
      "text/calendar",
    );
    setSaved(true);
  };

  return (
    <Dialog
      title="일정 내보내기"
      sub="단톡방에 붙이거나, 종이로 뽑거나, 캘린더에 넣어요"
      onClose={onClose}
      className="export-dialog"
    >
      {ready ? (
        <>
          <section className="export-section" aria-label="글로 복사">
            <div className="export-head">
              <h3 className="section-title">글로 복사</h3>
              <button
                type="button"
                className="btn primary"
                onClick={() => void copy()}
              >
                {copied === "done" ? "복사했어요" : "글 복사"}
              </button>
            </div>
            {copied === "failed" && (
              <Notice tone="warn">
                이 브라우저가 복사를 막았어요. 아래 글을 골라 두었으니 직접
                복사해 주세요.
              </Notice>
            )}
            <textarea
              ref={preview}
              className="input export-preview"
              readOnly
              value={text}
              aria-label="복사할 글 미리 보기"
            />
            <span className="visually-hidden" role="status">
              {copied === "done" ? "글을 복사했어요." : ""}
            </span>
          </section>

          <section className="dialog-section" aria-label="인쇄">
            <div className="export-head">
              <div className="export-text">
                <h3 className="section-title">인쇄</h3>
                <span className="sub small">
                  A4 세로에 맞췄어요. PDF로 저장하려면 인쇄 창에서 골라요.
                </span>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => window.print()}
              >
                인쇄하기
              </button>
            </div>
          </section>

          <section className="dialog-section" aria-label="캘린더 파일">
            <div className="export-head">
              <div className="export-text">
                <h3 className="section-title">캘린더 파일</h3>
                <span className="sub small">
                  {events.length === 0
                    ? "Day에 장소를 넣거나 숙소를 정하면 받을 수 있어요."
                    : "방문 시각이 없는 장소는 그날의 종일 일정에 모아 적어요. 다시 넣으면 같은 일정이 바뀌어요. 앱에 따라 하나 더 생길 수도 있어요."}
                </span>
              </div>
              <button
                type="button"
                className="btn"
                disabled={events.length === 0}
                onClick={save}
              >
                파일 받기
              </button>
            </div>
            {saved && (
              <Notice tone="ok">
                파일을 열어 캘린더에 넣어 주세요. 확장자는 .ics예요.
              </Notice>
            )}
          </section>

          <div className="dialog-section export-notes faint">
            {itinerary.unscheduled > 0 && (
              <span>
                Day를 정하지 않은 장소 {itinerary.unscheduled}곳은 넣지 않아요.
              </span>
            )}
            {isOverseas(trip) ? (
              <span>
                카카오맵에서 받은 이름은 넣지 않아요. 직접 적은 이름이나 찾은
                장소 이름을 쓰고 구글 지도 링크를 붙여요.
              </span>
            ) : (
              <span>
                카카오맵에서 받은 이름과 이동 시간은 넣지 않아요. 직접 적은
                이름이나 찾은 말을 쓰고 카카오맵 링크를 붙여요.
              </span>
            )}
          </div>
          <PrintSheet itinerary={itinerary} />
        </>
      ) : (
        <Loading label="일정을 불러오는 중이에요." />
      )}
    </Dialog>
  );
}
