import { useEffect, useId, useState, type ReactNode } from "react";
import { Avatar, CloseButton } from "../components/ui";
import { useFocusHandoff } from "../components/useFocusHandoff";
import { groupNews, partitionMentions } from "./newsEvents";
import { buildNewsDays, type NewsNames, type NewsRow } from "./newsText";
import type { News } from "./useNews";
import "./news.css";

/** 처음 보여 줄 줄 수와 `더 보기`로 더할 줄 수 */
const PAGE = 30;

/** "5분 전"을 다시 세는 간격 */
const CLOCK_MS = 30_000;

/**
 * 새 소식 패널(결정 0067). 새로 바뀐 것을 위에, 지난 소식을 아래에 둔다. 둘 다 날짜별로 최근 것부터다.
 * 여러 장소를 묶은 줄은 펼쳐서 장소를 고른다. 나머지는 누르면 카드가 열린다.
 */
export function NewsPanel({
  news,
  names,
  ready,
  onPin,
  onPacking,
  onLedger = onPacking,
  onDeleted,
  onClose,
  footer = null,
}: {
  news: News;
  names: NewsNames;
  /** 여행 문서를 받았는지. 받기 전에는 소식이 없다고 하지 않는다 */
  ready: boolean;
  onPin: (pinId: string) => void;
  onPacking: () => void;
  /** 가계부를 연다. 보낸 돈(결정 0100)의 소식을 누를 때다 */
  onLedger?: () => void;
  /** 지운 장소(결정 0078)를 연다 */
  onDeleted: () => void;
  onClose: () => void;
  /** 맨 아래에 둘 것. 여행 화면은 `이 기기 알림`(결정 0092)을 둔다 */
  footer?: ReactNode;
}) {
  const id = useId();
  const [box, handoff] = useFocusHandoff<HTMLElement>();
  const [limit, setLimit] = useState(PAGE);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  // 나를 부른 소식은 새것 가운데 맨 위에 따로 모은다. 지난 소식에서는 날짜 순서 그대로 둔다.
  const fresh = partitionMentions(groupNews(news.fresh));
  const past = groupNews(news.past);
  const freshCount = fresh.mentions.length + fresh.rest.length;
  const total = freshCount + past.length;
  let left = limit;
  const parts = [
    { name: "나를 불렀어요", fresh: true, all: fresh.mentions },
    { name: "새로 바뀐 것", fresh: true, all: fresh.rest },
    { name: "지난 소식", fresh: false, all: past },
  ].map(({ all, ...part }) => {
    const groups = all.slice(0, Math.max(0, left));
    left -= all.length;
    return { ...part, groups };
  });

  const press = (row: NewsRow) => {
    if (row.targets.length === 0) {
      if (row.kind === "delete") {
        onDeleted();
      } else if (row.kind === "payment" || row.kind === "received") {
        onLedger();
      } else if (row.pinId === null) {
        onPacking();
      } else {
        onPin(row.pinId);
      }
      return;
    }
    const next = new Set(opened);
    if (!next.delete(row.id)) {
      next.add(row.id);
    }
    setOpened(next);
  };

  return (
    <section
      ref={box}
      className="card news-panel"
      aria-labelledby={`${id}-title`}
    >
      <div className="row spread head-row panel-head">
        <div>
          <h2 id={`${id}-title`} className="paste-title">
            새 소식
          </h2>
          {ready && total > 0 && (
            <span className="faint" role="status">
              {freshCount > 0
                ? `새 소식이 ${freshCount}개 있어요.`
                : "새로 바뀐 것이 없어요."}
            </span>
          )}
        </div>
        <CloseButton onClick={onClose} />
      </div>
      {!ready && total === 0 && (
        <p className="faint">소식을 불러오는 중이에요.</p>
      )}
      {ready && total === 0 && (
        <p className="sub">
          아직 소식이 없어요. 친구가 장소를 넣거나 투표하면 여기에 모여요.
        </p>
      )}
      {parts.map(
        (part) =>
          part.groups.length > 0 && (
            <section
              key={part.name}
              className={part.fresh ? "news-part fresh" : "news-part"}
              aria-label={part.name}
            >
              {/* 새것만 있거나 지난 것만 있어도 어느 쪽인지 적는다 */}
              <h3>{part.name}</h3>
              {buildNewsDays(part.groups, names, now).map((day) => (
                <div key={day.label} className="news-day">
                  <h4>{day.label}</h4>
                  <ul>
                    {day.rows.map((row) => {
                      const isOpen = opened.has(row.id);
                      return (
                        <li key={row.id}>
                          <button
                            type="button"
                            className="news-row"
                            {...(row.targets.length > 0
                              ? { "aria-expanded": isOpen }
                              : {})}
                            onClick={() => press(row)}
                          >
                            <Avatar {...row.avatar} />
                            <span className="news-body">
                              <span className="news-text">
                                <strong>{row.name}</strong>
                                {row.rest}
                                {row.time !== null && (
                                  <span className="faint"> · {row.time}</span>
                                )}
                              </span>
                              {row.detail !== null && !isOpen && (
                                <span className="news-detail">
                                  {row.detail}
                                </span>
                              )}
                            </span>
                            {row.targets.length > 0 && <Chevron />}
                          </button>
                          {isOpen && row.targets.length > 0 && (
                            <ul className="news-targets">
                              {row.targets.map((target) => (
                                <li key={target.key}>
                                  <button
                                    type="button"
                                    onClick={() => onPin(target.pinId)}
                                  >
                                    {target.label}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          ),
      )}
      {total > limit && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            handoff();
            setLimit(limit + PAGE);
          }}
          data-focus-next
        >
          더 보기
        </button>
      )}
      <p
        className="faint"
        tabIndex={-1}
        data-focus-next={total > limit ? undefined : ""}
      >
        내가 한 일은 나오지 않아요. 바뀐 순서와 고친 메모도 나오지 않아요.
      </p>
      <button type="button" className="btn" onClick={onDeleted}>
        지운 장소 보기
      </button>
      {footer}
    </section>
  );
}

/** 누르면 묶은 장소가 펼쳐진다 */
function Chevron() {
  return (
    <svg
      className="news-chevron"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}
