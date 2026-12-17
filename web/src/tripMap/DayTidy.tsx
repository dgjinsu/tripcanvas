import { useEffect, useMemo, useState } from "react";
import type { DayFacts } from "../collab/tidy";
import { CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { formatKm } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import { dayColor } from "../trip/dayColors";
import { pinLabel, type PlaceLookup } from "./pinViews";
import { savedKm, tidyPlan, type TidyPlan } from "./tidyViews";
import "./tidy.css";

/**
 * 동선 정리 제안(결정 0066). 바꾸면 눈에 띄게 줄어드는 날에만 동선 아래에 한 줄이 나온다.
 * 펼친 제안은 펼친 때의 것을 그대로 보여 준다. 그사이 동선이 바뀌면 바꾸는 단추를 치우고 알린다.
 */
export function DayTidy({
  day,
  dayCount,
  pins,
  route,
  lodging,
  dayStarts,
  places,
  onPreview,
  onApply,
}: DayFacts & {
  places: ReadonlyMap<string, PlaceLookup>;
  /** 지도에 그릴 제안 순서. 접거나 낡으면 null이다. 렌더마다 같은 함수여야 한다 */
  onPreview: (path: LatLng[] | null) => void;
  /** 문서에 쓴다. 그사이 문서가 바뀌어 쓰지 않았으면 false다 */
  onApply: (plan: TidyPlan) => boolean;
}) {
  const live = useMemo(
    () => tidyPlan({ day, dayCount, pins, route, lodging, dayStarts }, places),
    [day, dayCount, pins, route, lodging, dayStarts, places],
  );
  const [box, handoff] = useFocusHandoff<HTMLDivElement>();
  const [opened, setOpened] = useState<TidyPlan | null>(null);
  /** 방금 바꾼 순서. 그 순서 그대로인 동안만 바꿨다고 적는다 */
  const [applied, setApplied] = useState<string | null>(null);
  const stale = opened !== null && opened.key !== live?.key;

  const path = opened && !stale ? opened.path : null;
  useEffect(() => {
    onPreview(path);
    return () => onPreview(null);
  }, [path, onPreview]);

  const show = (plan: TidyPlan | null) => {
    handoff();
    setOpened(plan);
  };
  const orderText = (ids: readonly string[]) => ids.join();

  if (opened === null) {
    if (live !== null) {
      return (
        <div ref={box} className="tidy-bar">
          <span>
            순서를 바꾸면 <strong>{savedKm(live)}</strong> 줄어요
          </span>
          <button
            type="button"
            className="btn small"
            data-focus-next
            onClick={() => show(live)}
          >
            순서 보기
          </button>
        </div>
      );
    }
    return applied !== null &&
      applied === orderText(route.days.get(day) ?? []) ? (
      <div ref={box}>
        <p className="tidy-done" tabIndex={-1} data-focus-next>
          순서를 바꿨어요. 되돌리기를 누르면 앞의 순서로 돌아와요.
        </p>
      </div>
    ) : null;
  }

  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const list = (ids: readonly string[], title: string, meters: number) => (
    <div className="tidy-side">
      <p>
        {title} <strong>{formatKm(meters)}</strong>
      </p>
      <ol aria-label={`${title} 순서`}>
        {ids.map((id, index) => {
          const pin = byId.get(id);
          return (
            <li key={id} className={opened.moved.has(id) ? "moved" : undefined}>
              <span
                className="tidy-number"
                style={{ background: dayColor(day) }}
                aria-hidden="true"
              >
                {index + 1}
              </span>
              <span className="tidy-name">{pin && pinLabel(pin, places)}</span>
              {opened.moved.has(id) && (
                <span className="visually-hidden">자리가 바뀌어요</span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );

  return (
    <div ref={box}>
      <div
        className="tidy"
        role="group"
        aria-label="동선 정리 제안"
        tabIndex={-1}
        data-focus-next
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            show(null);
          }
        }}
      >
        <div className="tidy-head">
          <strong>
            {stale ? "제안이 낡았어요" : `${savedKm(opened)} 줄어드는 순서예요`}
          </strong>
          <CloseButton label="제안 닫기" onClick={() => show(null)} />
        </div>
        {!stale && (
          <>
            <div className="tidy-sides">
              {list(opened.before, "지금", opened.beforeMeters)}
              {list(opened.next, "바꾸면", opened.afterMeters)}
            </div>
            <p className="faint">
              직선 거리로 셌어요.
              {opened.unknown > 0 &&
                ` 위치를 모르는 ${opened.unknown}곳은 제자리에 뒀어요.`}
            </p>
          </>
        )}
        <p className="tidy-stale" role="status">
          {stale &&
            `그사이 Day ${day}의 동선이 바뀌었어요. 순서는 바꾸지 않았어요.`}
        </p>
        <button
          type="button"
          className={stale ? "btn" : "btn primary"}
          onClick={() => {
            if (stale) {
              show(live);
            } else if (onApply(opened)) {
              setApplied(orderText(opened.next));
              show(null);
            }
            // 쓰지 않았으면 문서가 바뀐 것이다. 다시 그릴 때 위의 알림이 나온다.
          }}
        >
          {!stale ? "이 순서로 바꾸기" : live ? "새 제안 보기" : "닫기"}
        </button>
      </div>
    </div>
  );
}
