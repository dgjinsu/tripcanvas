import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { SiteFooter } from "../components/SiteFooter";
import { TopBar } from "../components/ui";
import { SITE_INFO, type SiteInfo } from "../legal/siteInfo";
import { countHelpItems, searchHelp, splitButtonNames } from "./helpSearch";
import {
  HELP_TOPICS,
  POPULAR_QUERIES,
  type HelpItem,
  type HelpTopicId,
} from "./helpTopics";
import "./help.css";

const line = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const ICONS: Record<HelpTopicId, ReactNode> = {
  start: (
    <svg {...line}>
      <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
    </svg>
  ),
  collect: (
    <svg {...line}>
      <path d="M12 21s-6-6.5-6-11a6 6 0 0112 0c0 4.5-6 11-6 11z" />
      <circle cx="12" cy="10" r="2" />
    </svg>
  ),
  vote: (
    <svg {...line}>
      <path d="M4 12l5 5L20 6" />
    </svg>
  ),
  lodging: (
    <svg {...line}>
      <path d="M3 11l9-7 9 7v9H3z" />
    </svg>
  ),
  route: (
    <svg {...line}>
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="6" r="2" />
      <path d="M8 18h6a4 4 0 000-8h-4a4 4 0 010-8h6" />
    </svg>
  ),
  ledger: (
    <svg {...line}>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10h18M15 15h3" />
    </svg>
  ),
  packing: (
    <svg {...line}>
      <path d="M10 6h10M10 12h10M10 18h10" />
      <path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17" />
    </svg>
  ),
  overseas: (
    <svg {...line}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 010 18a14 14 0 010-18z" />
    </svg>
  ),
  phone: (
    <svg {...line}>
      <rect x="7" y="2" width="10" height="20" rx="2" />
      <path d="M11 18h2" />
    </svg>
  ),
};

function topicAnchor(id: HelpTopicId): string {
  return `help-${id}`;
}

function Answer({ lines }: { lines: readonly string[] }) {
  return (
    <div className="help-answer">
      {lines.map((text) => (
        <p key={text}>
          {splitButtonNames(text).map((part, index) =>
            part.button ? (
              <strong key={index}>{part.text}</strong>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
        </p>
      ))}
    </div>
  );
}

function Question({ item, open }: { item: HelpItem; open: boolean }) {
  return (
    <details className="help-question" open={open}>
      <summary>
        <span>{item.question}</span>
        <svg {...line} width={18} height={18} className="help-chevron">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </summary>
      <Answer lines={item.answer} />
    </details>
  );
}

/**
 * 도움말(`/help`, 시안 W08, 결정 0090). docs/product.md에 있는 기능만 자주 묻는 질문으로 설명한다.
 * 검색칸은 이 페이지의 질문과 답만 거른다. 서버를 부르지 않는다.
 */
export function HelpPage({ info = SITE_INFO }: { info?: SiteInfo }) {
  const [query, setQuery] = useState("");
  const { hash } = useLocation();
  const searchId = useId();
  const searching = query.trim() !== "";
  const topics = searchHelp(HELP_TOPICS, query);
  const found = countHelpItems(topics);

  // 처음 그릴 때 주소의 #주제로 옮긴다. 화면을 그리기 전에는 브라우저가 그 자리를 찾지 못한다.
  useEffect(() => {
    if (hash.length > 1) {
      document
        .getElementById(decodeURIComponent(hash.slice(1)))
        ?.scrollIntoView?.();
    }
    // 처음 한 번만 옮긴다. 주제 카드를 누를 때는 브라우저가 옮긴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="page help-page">
      <TopBar end={<Link to="/">내 여행</Link>}>
        <span className="help-topbar-label">도움말</span>
      </TopBar>

      <section className="help-hero" aria-labelledby="help-title">
        <h1 id="help-title" className="page-title">
          무엇을 도와드릴까요?
        </h1>
        <label className="help-search" htmlFor={searchId}>
          <svg {...line} stroke="#5B6370">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-4-4" />
          </svg>
          <span className="visually-hidden">도움말 검색</span>
          <input
            id={searchId}
            type="search"
            value={query}
            placeholder="궁금한 것을 검색해요"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="help-popular">
          <span className="faint">많이 찾는 말</span>
          {POPULAR_QUERIES.map((word) => (
            <button
              key={word}
              type="button"
              className="chip help-chip"
              aria-pressed={query === word}
              onClick={() => setQuery(query === word ? "" : word)}
            >
              {word}
            </button>
          ))}
        </div>
      </section>

      <main className="help-main">
        {searching ? (
          <p className="sub" role="status">
            {found > 0
              ? `질문 ${found}개를 찾았어요.`
              : "맞는 질문이 없어요. 다른 말로 찾아 주세요."}
          </p>
        ) : (
          <section aria-labelledby="help-topics" className="help-block">
            <h2 id="help-topics" className="help-h2">
              주제별로 보기
            </h2>
            <div className="help-topics">
              {HELP_TOPICS.map((topic) => (
                <a
                  key={topic.id}
                  href={`#${topicAnchor(topic.id)}`}
                  className="help-topic"
                >
                  <span className="help-icon">{ICONS[topic.id]}</span>
                  <span className="help-topic-text">
                    <strong>{topic.title}</strong>
                    <span className="sub">{topic.summary}</span>
                  </span>
                </a>
              ))}
            </div>
          </section>
        )}

        {topics.map((topic) => (
          <section
            key={topic.id}
            id={topicAnchor(topic.id)}
            className="help-block help-faq"
            aria-labelledby={`${topicAnchor(topic.id)}-title`}
          >
            <h2 id={`${topicAnchor(topic.id)}-title`} className="help-h2">
              {topic.title}
            </h2>
            <div className="help-list">
              {topic.items.map((item) => (
                <Question key={item.id} item={item} open={searching} />
              ))}
            </div>
          </section>
        ))}

        {info.email !== null && (
          <section className="help-contact" aria-labelledby="help-contact">
            <span className="help-icon large">
              <svg {...line} width={24} height={24}>
                <path d="M4 5h16v11H9l-5 4z" />
                <path d="M9 10h6" />
              </svg>
            </span>
            <div className="help-contact-text">
              <h2 id="help-contact" className="help-h2 small">
                원하는 답을 못 찾았나요?
              </h2>
              <p className="sub">궁금한 점을 메일로 보내 주세요.</p>
            </div>
            <a className="btn primary" href={`mailto:${info.email}`}>
              메일 보내기
            </a>
          </section>
        )}
      </main>

      <SiteFooter info={info} />
    </div>
  );
}
