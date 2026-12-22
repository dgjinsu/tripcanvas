import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { SiteFooter } from "../components/SiteFooter";
import { TopBar } from "../components/ui";
import type { SiteInfo } from "./siteInfo";
import "./legal.css";

export interface LegalSection {
  id: string;
  title: string;
}

const TABS = [
  { key: "terms", to: "/terms", label: "이용약관" },
  { key: "privacy", to: "/privacy", label: "개인정보 처리방침" },
] as const;

/**
 * 이용약관과 개인정보 처리방침의 틀(시안 W09, 결정 0090).
 * 위에 두 문서를 오가는 탭, 왼쪽에 목차, 가운데에 본문을 둔다. 휴대폰에서는 목차를 감춘다.
 */
export function LegalLayout({
  current,
  title,
  effectiveDate,
  sections,
  info,
  children,
}: {
  current: (typeof TABS)[number]["key"];
  title: string;
  effectiveDate: string;
  sections: readonly LegalSection[];
  info: SiteInfo;
  children: ReactNode;
}) {
  const { hash } = useLocation();

  // 처음 그릴 때 주소의 #목차로 옮긴다. 화면을 그리기 전에는 브라우저가 그 자리를 찾지 못한다.
  useEffect(() => {
    if (hash.length > 1) {
      document
        .getElementById(decodeURIComponent(hash.slice(1)))
        ?.scrollIntoView?.();
    }
    // 처음 한 번만 옮긴다. 목차를 누를 때는 브라우저가 옮긴다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="page legal-page">
      <TopBar end={<Link to="/help">도움말</Link>} />
      <main>
        <div className="legal-head">
          <div className="legal-head-inner">
            <h1 className="page-title">약관과 정책</h1>
            <nav aria-label="약관 종류" className="legal-tabs">
              {TABS.map((tab) => (
                <Link
                  key={tab.key}
                  to={tab.to}
                  className="legal-tab"
                  aria-current={tab.key === current ? "page" : undefined}
                  onClick={() => window.scrollTo(0, 0)}
                >
                  {tab.label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
        <div className="legal-body">
          <nav aria-label={`${title} 목차`} className="legal-toc">
            <span className="faint legal-toc-title">목차</span>
            {sections.map((section) => (
              <a key={section.id} href={`#${section.id}`}>
                {section.title}
              </a>
            ))}
          </nav>
          <article className="legal-article" aria-labelledby="legal-title">
            <div className="legal-article-head">
              <h2 id="legal-title">{title}</h2>
              <span className="sub">시행일 {effectiveDate}</span>
            </div>
            {children}
          </article>
        </div>
      </main>
      <SiteFooter info={info} />
    </div>
  );
}

/** 본문의 한 조. 목차의 id와 제목을 같이 쓴다 */
export function LegalArticle({
  section,
  children,
}: {
  section: LegalSection;
  children: ReactNode;
}) {
  return (
    <section
      id={section.id}
      className="legal-section"
      aria-labelledby={`${section.id}-title`}
    >
      <h3 id={`${section.id}-title`}>{section.title}</h3>
      {children}
    </section>
  );
}
