import { Link } from "react-router";
import {
  linkProblemView,
  type LinkProblem,
  type ReasonIcon,
} from "../auth/linkProblem";
import { KakaoLoginButton, TopBar } from "../components/ui";
import "./statePages.css";

/** 링크로 들어갈 수 없을 때(W52). 없는 초대, 만료된 초대, 거절된 토큰, 들어갈 수 없는 여행 */
export function LinkErrorPage({
  problem,
  onRetry,
}: {
  problem: LinkProblem;
  /** `다시 시도`를 누르면 부른다. 보기(`linkProblemView`)가 다시 시도를 둘 때만 버튼이 보인다. */
  onRetry?: () => void;
}) {
  const view = linkProblemView(problem);
  return (
    <div className="page state-page">
      <TopBar />
      <main className="state-main">
        <section className="link-error card" aria-labelledby="link-error-title">
          <div className="link-error-head">
            <span className="link-error-badge">
              <BrokenLinkIcon />
            </span>
            <h1 id="link-error-title">{view.title}</h1>
            <p>{view.lead}</p>
          </div>

          <ul className="link-reasons">
            {view.reasons.map((reason) => (
              <li key={reason.title}>
                <ReasonMark icon={reason.icon} />
                <div>
                  <strong>{reason.title}</strong>
                  <p>{reason.text}</p>
                </div>
              </li>
            ))}
          </ul>

          {view.login && <KakaoLoginButton />}

          <div className="link-hint">
            <ChatIcon />
            <div>
              <strong>초대한 사람에게 새 링크 받기</strong>
              <p>
                초대한 사람에게 링크를 다시 보내 달라고 말해 주세요. 새 링크를
                열면 바로 들어와요.
              </p>
            </div>
          </div>

          <div className="state-actions">
            {view.retry && onRetry && (
              <button type="button" className="btn primary" onClick={onRetry}>
                다시 시도
              </button>
            )}
            <Link
              to="/"
              className={view.retry && onRetry ? "btn" : "btn primary"}
            >
              {view.home}
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

function BrokenLinkIcon() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...line}
    >
      <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-.6.6" />
      <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l.6-.6" />
      <path d="M4 4l16 16" />
    </svg>
  );
}

function ChatIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...line}
    >
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  );
}

function ReasonMark({ icon }: { icon: ReasonIcon }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      {...line}
    >
      {icon === "expired" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      )}
      {icon === "missing" && (
        <>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4M8 11h6" />
        </>
      )}
      {icon === "removed" && (
        <>
          <circle cx="10" cy="8" r="4" />
          <path d="M3 21a7 7 0 0114 0M16 11h6" />
        </>
      )}
      {icon === "login" && (
        <>
          <path d="M10 17l5-5-5-5M15 12H3" />
          <path d="M14 3h5a2 2 0 012 2v14a2 2 0 01-2 2h-5" />
        </>
      )}
      {icon === "invite" && (
        <>
          <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1" />
          <path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />
        </>
      )}
    </svg>
  );
}
